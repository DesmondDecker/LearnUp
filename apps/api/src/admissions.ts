import express, { Router } from "express";
import mongoose from "mongoose";
import { randomBytes } from "crypto";
import { z } from "zod";
import { Application, Audit, Enrolment, Membership, ParentLink, School, Student, assertRoom } from "./models";
import { notifyUser } from "./notify";
import { send, store } from "./files";
import { HttpError, auth, schoolRole } from "./http";

export const admissions = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const OPEN = ["submitted", "info_requested"] as const;

// Documents live in the database, never at a public URL.
admissions.post(
  "/applications/:id/documents",
  auth,
  express.raw({ type: ["image/jpeg", "image/png", "application/pdf"], limit: "5mb" }),
  async (req, res) => {
    const app = await Application.findOne({
      _id: id.parse(String(req.params.id)),
      parentId: res.locals.userId,
      status: { $in: OPEN },
    });
    if (!app) throw new HttpError(404, "Application not found or already decided");
    if (app.documents.length >= 6) throw new HttpError(400, "Limit of 6 documents reached");
    const name = String(req.query.name ?? "document").slice(0, 120);
    const { fileId, mime } = await store(req, "documents");
    app.documents.push({ fileId, name, mime });
    await app.save();
    res.status(201).json(app);
  },
);

admissions.get("/applications/:id/documents/:fileId", auth, async (req, res) => {
  const app = await Application.findById(id.parse(String(req.params.id)));
  const doc = app?.documents.find((d) => String(d.fileId) === String(req.params.fileId));
  const allowed =
    app &&
    (String(app.parentId) === res.locals.userId ||
      (await Membership.exists({
        schoolId: app.schoolId,
        userId: res.locals.userId,
        role: { $in: ["school_admin", "admissions"] },
      })));
  if (!doc || !allowed) throw new HttpError(404, "Document not found");
  res.set("Cache-Control", "no-store");
  await send(res, "documents", doc.fileId as any, doc.mime!);
});

admissions.post("/applications/:id/reply", auth, async (req, res) => {
  const { reply } = z.object({ reply: z.string().trim().min(1).max(1000) }).parse(req.body);
  const app = await Application.findOneAndUpdate(
    { _id: id.parse(String(req.params.id)), parentId: res.locals.userId, status: "info_requested" },
    { parentReply: reply, status: "submitted" },
    { returnDocument: "after" },
  );
  if (!app) throw new HttpError(404, "No information was requested");
  res.json(app);
});

admissions.post(
  "/schools/:schoolId/applications/:id/decision",
  auth,
  schoolRole("school_admin", "admissions"),
  async (req, res) => {
    const d = z
      .object({
        decision: z.enum(["approved", "rejected", "info_requested"]),
        note: z.string().trim().max(1000).default(""),
        admissionNumber: z.string().trim().max(40).optional(),
        learnupId: z.string().trim().toUpperCase().optional(),
      })
      .parse(req.body);
    if (d.decision !== "approved" && !d.note) throw new HttpError(400, "Add a note for the parent");
    const schoolId = String(req.params.schoolId);
    await mongoose.connection.transaction(async (session) => {
      const app = await Application.findOne({
        _id: id.parse(String(req.params.id)),
        schoolId,
        status: { $in: OPEN },
      }).session(session);
      if (!app) throw new HttpError(404, "Application not found or already decided");
      if (d.decision === "approved") {
        const school = (await School.findById(schoolId).session(session))!,
          min = school.minDocuments;
        if (app.type !== "enrolled" && school.applicationFee && !app.feeReference)
          throw new HttpError(400, "Record the application fee first");
        if (app.type !== "enrolled" && app.documents.length < min)
          throw new HttpError(400, `This school needs ${min} documents before approval`);
        let student;
        if (d.learnupId) {
          // Second parent or returning child: link only if already at this school and the birth date matches.
          student = await Student.findOne({ learnupId: d.learnupId, dateOfBirth: app.dateOfBirth }).session(session);
          if (
            !student ||
            !(await Enrolment.exists({ studentId: student._id, schoolId, active: true }).session(session))
          )
            throw new HttpError(400, "No matching student at your school");
        } else {
          if (!(await assertRoom(schoolId))) throw new HttpError(409, "Your plan’s student limit is reached");
          [student] = await Student.create(
            [
              {
                learnupId: "LU-" + randomBytes(5).toString("hex").toUpperCase(),
                fullName: app.childName,
                dateOfBirth: app.dateOfBirth,
                gender: app.gender,
              },
            ],
            { session },
          );
          await Enrolment.create(
            [
              {
                studentId: student._id,
                schoolId,
                className: app.classSought,
                admissionNumber: d.admissionNumber || app.admissionNumber || undefined,
              },
            ],
            { session },
          );
        }
        await ParentLink.updateOne(
          { parentId: app.parentId, studentId: student._id },
          { relationship: app.relationship },
          { upsert: true, session },
        );
        app.studentId = student._id;
      }
      app.status = d.decision;
      app.schoolNote = d.note;
      await app.save({ session });
      await Audit.create(
        [{ actorId: res.locals.userId, schoolId, action: `application.${d.decision}`, targetId: app.id }],
        { session },
      );
    });
    const done = await Application.findById(String(req.params.id));
    await notifyUser(
      done!.parentId,
      `application:${done!.id}:${d.decision}:${done!.updatedAt.getTime()}`,
      "Application update",
      `${done!.childName}: ${d.decision.replace("_", " ")}. ${d.note}`,
    );
    res.json({ status: d.decision });
  },
);

admissions.get("/me/children", auth, async (_req, res) => {
  const links = await ParentLink.find({ parentId: res.locals.userId }).populate("studentId").lean();
  const enrolments = await Enrolment.find({ studentId: { $in: links.map((l) => l.studentId._id) }, active: true })
    .populate("schoolId", "name logo")
    .lean();
  res.json(
    links.map((l) => ({
      student: l.studentId,
      enrolment: enrolments.find((e) => String(e.studentId) === String(l.studentId._id)),
    })),
  );
});

admissions.post(
  "/schools/:schoolId/applications/:id/fee",
  auth,
  schoolRole("school_admin", "admissions", "finance"),
  async (req, res) => {
    const { reference } = z.object({ reference: z.string().trim().min(3).max(80) }).parse(req.body);
    const app = await Application.findOneAndUpdate(
      { _id: id.parse(String(req.params.id)), schoolId: String(req.params.schoolId) },
      { feeReference: reference },
    );
    if (!app) throw new HttpError(404, "Application not found");
    await Audit.create({
      actorId: res.locals.userId,
      schoolId: app.schoolId,
      action: "application.fee",
      targetId: app.id,
    });
    res.status(204).end();
  },
);

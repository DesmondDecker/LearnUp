import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Assessment, Attendance, Audit, Enrolment, ParentLink, School, Transfer, assertRoom } from "./models";
import { notifyUser } from "./notify";
import { endTransport } from "./community";
import { HttpError, auth, schoolRole } from "./http";

export const transfers = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const officer = schoolRole("school_admin", "admissions");
const note = z.string().trim().max(1000).default("");

transfers.post("/transfers", auth, async (req, res) => {
  const d = z.object({ studentId: id, toSchoolId: id, classSought: z.string().trim().min(1).max(80) }).parse(req.body);
  if (!(await ParentLink.exists({ parentId: res.locals.userId, studentId: d.studentId })))
    throw new HttpError(404, "Child not found");
  const current = await Enrolment.findOne({ studentId: d.studentId, active: true });
  if (!current) throw new HttpError(400, "This child is not currently enrolled");
  if (String(current.schoolId) === d.toSchoolId) throw new HttpError(400, "Your child already attends this school");
  if (!(await School.exists({ _id: d.toSchoolId, status: "verified" }))) throw new HttpError(404, "School not found");
  res.status(201).json(await Transfer.create({ ...d, parentId: res.locals.userId, fromSchoolId: current.schoolId }));
});

const list = (filter: object) =>
  Transfer.find(filter)
    .populate("studentId", "fullName learnupId")
    .populate("fromSchoolId toSchoolId", "name")
    .sort({ createdAt: -1 })
    .limit(100);

transfers.get("/transfers/mine", auth, async (_req, res) => {
  res.json(await list({ parentId: res.locals.userId }).select("-records"));
});

transfers.post("/transfers/:tid/cancel", auth, async (req, res) => {
  const t = await Transfer.findOneAndUpdate(
    { _id: id.parse(String(req.params.tid)), parentId: res.locals.userId, open: true },
    { status: "cancelled", open: false },
  );
  if (!t) throw new HttpError(404, "No open transfer to cancel");
  res.status(204).end();
});

transfers.get("/schools/:schoolId/transfers", auth, officer, async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const rows = await list({ $or: [{ fromSchoolId: schoolId }, { toSchoolId: schoolId }] });
  res.json(
    rows.map((t) => {
      const o = t.toObject();
      const incoming = String((o.toSchoolId as any)._id) === schoolId;
      // The destination sees records only after release, and not after refusing or cancellation.
      if (!incoming || !["released", "accepted"].includes(o.status)) delete o.records;
      return { ...o, incoming };
    }),
  );
});

transfers.post("/schools/:schoolId/transfers/:tid/release", auth, officer, async (req, res) => {
  const d = z.object({ approve: z.enum(["yes", "no"]), note }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  const t = await Transfer.findOne({
    _id: id.parse(String(req.params.tid)),
    fromSchoolId: schoolId,
    status: "requested",
  });
  if (!t) throw new HttpError(404, "Transfer not found or already handled");
  let records;
  if (d.approve === "yes") {
    const sid = String(t.studentId);
    const results = await Assessment.find({ schoolId, published: true, "scores.studentId": sid });
    records = {
      source: (await School.findById(schoolId))!.name,
      releasedAt: new Date(),
      enrolments: await Enrolment.find({ studentId: sid, schoolId })
        .select("className admissionNumber createdAt -_id")
        .lean(),
      results: results.map((a) => ({
        subject: a.subject,
        term: a.term,
        title: a.title,
        maxScore: a.maxScore,
        score: a.scores.find((s) => String(s.studentId) === sid)!.score,
      })),
      attendance: await Attendance.find({ studentId: sid, schoolId })
        .select("date status -_id")
        .sort({ date: 1 })
        .lean(),
    };
  }
  const done = await Transfer.updateOne(
    { _id: t._id, status: "requested" },
    { status: records ? "released" : "declined", open: !!records, note: d.note, records },
  );
  if (!done.modifiedCount) throw new HttpError(409, "Transfer was just changed");
  await Audit.create({
    actorId: res.locals.userId,
    schoolId,
    action: records ? "transfer.release" : "transfer.decline",
    targetId: t.id,
  });
  await notifyUser(
    t.parentId,
    `transfer:${t.id}:release`,
    "Transfer update",
    records ? "Records were sent to the new school." : "The current school declined the transfer.",
  );
  res.status(204).end();
});

transfers.post("/schools/:schoolId/transfers/:tid/decision", auth, officer, async (req, res) => {
  const d = z
    .object({ approve: z.enum(["yes", "no"]), note, admissionNumber: z.string().trim().max(40).optional() })
    .parse(req.body);
  const schoolId = String(req.params.schoolId);
  await mongoose.connection.transaction(async (session) => {
    const t = await Transfer.findOne({
      _id: id.parse(String(req.params.tid)),
      toSchoolId: schoolId,
      status: "released",
    }).session(session);
    if (!t) throw new HttpError(404, "Transfer not found or records not yet released");
    if (d.approve === "yes") {
      if (!(await assertRoom(schoolId))) throw new HttpError(409, "Your plan’s student limit is reached");
      const old = await Enrolment.updateOne(
        { studentId: t.studentId, schoolId: t.fromSchoolId, active: true },
        { active: false },
        { session },
      );
      if (!old.modifiedCount) throw new HttpError(409, "The child is no longer at the previous school");
      await endTransport({ studentId: t.studentId, schoolId: t.fromSchoolId, open: true }, session);
      await Enrolment.create(
        [
          {
            studentId: t.studentId,
            schoolId,
            className: t.classSought,
            admissionNumber: d.admissionNumber || undefined,
          },
        ],
        { session },
      );
    }
    t.status = d.approve === "yes" ? "accepted" : "rejected";
    t.open = false;
    t.note = d.note;
    await t.save({ session });
    await Audit.create([{ actorId: res.locals.userId, schoolId, action: `transfer.${t.status}`, targetId: t.id }], {
      session,
    });
  });
  const t = (await Transfer.findById(String(req.params.tid)))!;
  await notifyUser(
    t.parentId,
    `transfer:${t.id}:decision`,
    "Transfer decision",
    `The new school ${t.status} the transfer. ${d.note}`,
  );
  res.status(204).end();
});

import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { Audit, Classroom, Enrolment, ParentLink, School, Student } from "./models";
import { HttpError, auth, schoolRole } from "./http";
import { limiter } from "./limits";
import { endTransport } from "./community";
import { reports } from "./students";

export const roster = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const office = schoolRole("school_admin", "admissions");
const row = z.object({
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().date(),
  gender: z.enum(["female", "male"]),
  className: z.string().trim().min(1).max(80),
  admissionNumber: z.string().trim().max(40).optional(),
});

// Rows are checked one by one; good rows are saved and bad ones reported with their line number.
roster.post("/schools/:schoolId/import", auth, office, async (req, res) => {
  const { rows } = z.object({ rows: z.array(z.record(z.string(), z.string())).min(1).max(200) }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  const school = (await School.findById(schoolId))!;
  const classes = await Classroom.find({ schoolId }).sort({ year: 1 });
  let room = school.studentLimit
    ? school.studentLimit - (await Enrolment.countDocuments({ schoolId, active: true }))
    : Infinity;
  const created: object[] = [],
    failed: { line: number; reason: string }[] = [];
  for (const [i, raw] of rows.entries()) {
    const line = i + 2,
      p = row.safeParse({ ...raw, gender: raw.gender?.toLowerCase() });
    if (!p.success) {
      failed.push({ line, reason: `Check ${p.error.issues[0].path.join(".")}` });
      continue;
    }
    const d = p.data;
    const same = await Student.find({ fullName: d.fullName, dateOfBirth: d.dateOfBirth });
    if (await Enrolment.exists({ schoolId, active: true, studentId: { $in: same.map((s) => s._id) } })) {
      failed.push({ line, reason: "Already enrolled" });
      continue;
    }
    if (room-- <= 0) {
      failed.push({ line, reason: "Student limit reached" });
      continue;
    }
    const code = randomBytes(5).toString("hex"),
      learnupId = "LU-" + randomBytes(5).toString("hex").toUpperCase();
    try {
      await mongoose.connection.transaction(async (session) => {
        const [s] = await Student.create(
          [
            {
              learnupId,
              fullName: d.fullName,
              dateOfBirth: d.dateOfBirth,
              gender: d.gender,
              claimHash: hash(code),
              claimExpires: new Date(Date.now() + 14 * 864e5),
            },
          ],
          { session },
        );
        await Enrolment.create(
          [
            {
              studentId: s._id,
              schoolId,
              className: d.className,
              admissionNumber: d.admissionNumber || undefined,
              classId: classes.filter((c) => c.name.toLowerCase() === d.className.toLowerCase()).pop()?._id,
            },
          ],
          { session },
        );
      });
      created.push({ fullName: d.fullName, className: d.className, learnupId, code });
    } catch (e: any) {
      failed.push({ line, reason: e.code === 11000 ? "Admission number already used" : "Could not be saved" });
    }
  }
  await Audit.create({
    actorId: res.locals.userId,
    schoolId,
    action: `students.import ${created.length}`,
    targetId: schoolId,
  });
  res.json({ created, failed });
});

roster.post("/schools/:schoolId/students/:sid/code", auth, office, async (req, res) => {
  const studentId = id.parse(req.params.sid);
  if (!(await Enrolment.exists({ schoolId: String(req.params.schoolId), studentId, active: true })))
    throw new HttpError(404, "Student not found");
  const code = randomBytes(5).toString("hex");
  await Student.updateOne(
    { _id: studentId },
    { claimHash: hash(code), claimExpires: new Date(Date.now() + 14 * 864e5) },
  );
  res.json({ code });
});

// A parent needs the ID, the school's one-time code and the child's date of birth.
roster.post(
  "/me/claim",
  auth,
  limiter("claim", 15 * 60_000, 10, (req) => String(req.ip)),
  async (req, res) => {
    const d = z
      .object({
        learnupId: z.string().trim().toUpperCase(),
        code: z.string().trim().toLowerCase(),
        dateOfBirth: z.string().date(),
        relationship: z.string().trim().min(2).max(40),
      })
      .parse(req.body);
    const s = await Student.findOneAndUpdate(
      {
        learnupId: d.learnupId,
        claimHash: hash(d.code),
        dateOfBirth: d.dateOfBirth,
        claimExpires: { $gt: new Date() },
      },
      { $unset: { claimHash: 1 } },
    );
    if (!s) throw new HttpError(400, "Those details don't match");
    await ParentLink.updateOne(
      { parentId: res.locals.userId, studentId: s._id },
      { relationship: d.relationship },
      { upsert: true },
    );
    res.status(204).end();
  },
);

// End of year: move a class up, keep repeaters where they are, or graduate the leavers.
roster.post("/schools/:schoolId/classes/:classId/promote", auth, schoolRole("school_admin"), async (req, res) => {
  const d = z
    .object({ to: z.union([id, z.literal("graduate")]), repeat: z.array(id).max(200).default([]) })
    .parse(req.body);
  const schoolId = String(req.params.schoolId),
    classId = id.parse(req.params.classId);
  const target = d.to === "graduate" ? null : await Classroom.findOne({ _id: d.to, schoolId });
  if (d.to !== "graduate" && (!target || d.to === classId))
    throw new HttpError(400, "Choose a different class at your school");
  let moved = 0;
  await mongoose.connection.transaction(async (session) => {
    const list = await Enrolment.find({ schoolId, classId, active: true, studentId: { $nin: d.repeat } }).session(
      session,
    );
    for (const e of list) {
      if (target) e.set({ classId: target._id, className: target.name });
      else {
        e.set({ active: false, graduated: true });
        await endTransport({ schoolId, studentId: e.studentId, open: true }, session);
      }
      await e.save({ session });
    }
    moved = list.length;
  });
  await Audit.create({
    actorId: res.locals.userId,
    schoolId,
    action: `class.${target ? "promote" : "graduate"} ${moved}`,
    targetId: classId,
  });
  res.json({ moved });
});

roster.get(
  "/schools/:schoolId/classes/:classId/report-cards",
  auth,
  schoolRole("school_admin", "management"),
  async (req, res) => {
    const schoolId = String(req.params.schoolId);
    const list = await Enrolment.find({ schoolId, classId: id.parse(req.params.classId), active: true }).populate<{
      studentId: any;
    }>("studentId", "fullName learnupId");
    const school = (await School.findById(schoolId))!,
      name = school.name;
    res.json(
      await Promise.all(
        list.map(async (e) => ({
          student: e.studentId,
          className: e.className,
          logo: school.logo,
          reports: (await reports(String(e.studentId._id))).filter((r) => r.school === name),
        })),
      ),
    );
  },
);

import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
  Assessment,
  Attendance,
  CalendarEvent,
  Classroom,
  Membership,
  PriorRecord,
  Remark,
  Enrolment,
  ParentLink,
  School,
  Student,
  User,
} from "./models";
import { rawFile, send, store } from "./files";
import { HttpError, auth, schoolRole } from "./http";

export const students = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const limit = rateLimit({ windowMs: 15 * 60_000, limit: 20 });

async function parentOf(userId: string, studentId: string) {
  if (!(await ParentLink.exists({ parentId: userId, studentId: id.parse(studentId) })))
    throw new HttpError(404, "Child not found");
}

// A report card totals the published results per subject, for each school and term.
export async function reports(studentId: string) {
  const list = await Assessment.find({ published: true, "scores.studentId": studentId }).sort({ createdAt: -1 });
  const schools = await School.find({ _id: { $in: list.map((a) => a.schoolId) } });
  const cards = new Map<
    string,
    { school: string; term: string; subjects: Map<string, [number, number]>; bands: any }
  >();
  for (const a of list) {
    const school = schools.find((s) => s.id === String(a.schoolId))!;
    const year = a.createdAt.getUTCFullYear(),
      key = `${school.id}|${year}|${a.term}`;
    const card = cards.get(key) ?? {
      school: school.name,
      term: `${a.term} (${year})`,
      subjects: new Map(),
      bands: school.grading,
    };
    const [got, max] = card.subjects.get(a.subject) ?? [0, 0];
    card.subjects.set(a.subject, [
      got + a.scores.find((s) => String(s.studentId) === studentId)!.score!,
      max + a.maxScore,
    ]);
    cards.set(key, card);
  }
  const remarks = await Remark.find({ studentId });
  return [...cards.entries()].map(([key, c]) => ({
    remark: remarks.find((r) => key.startsWith(String(r.schoolId)) && `${r.term} (${key.split("|")[1]})` === c.term)
      ?.text,
    school: c.school,
    term: c.term,
    subjects: [...c.subjects].map(([subject, [got, max]]) => {
      const percent = Math.round((got / max) * 100);
      return { subject, percent, grade: c.bands.find((b: any) => percent >= b.min)?.grade };
    }),
  }));
}

async function identity(studentId: string) {
  const student = await Student.findById(studentId);
  if (!student) throw new HttpError(404, "Student not found");
  if (!student.verifyToken)
    await Student.updateOne({ _id: studentId, verifyToken: null }, { verifyToken: randomBytes(16).toString("hex") });
  const enrolment = await Enrolment.findOne({ studentId, active: true }).populate<{
    schoolId: { name: string; _id: any };
  }>("schoolId", "name");
  return { student: (await Student.findById(studentId))!, enrolment };
}

students.get("/me/children/:studentId/card", auth, async (req, res) => {
  const sid = String(req.params.studentId);
  await parentOf(res.locals.userId, sid);
  res.json({ ...(await identity(sid)), reports: await reports(sid) });
});

// The parent creates the code, so a LearnUp ID alone never opens an account.
students.post("/me/children/:studentId/activation", auth, async (req, res) => {
  const sid = String(req.params.studentId);
  await parentOf(res.locals.userId, sid);
  const e = await Enrolment.findOne({ studentId: sid, active: true });
  if (!e || !(await School.exists({ _id: e.schoolId, studentAccounts: true })))
    throw new HttpError(403, "The school has not turned on student logins");
  const code = randomBytes(5).toString("hex");
  await Student.updateOne(
    { _id: sid },
    { activationHash: hash(code), activationExpires: new Date(Date.now() + 24 * 3600_000) },
  );
  res.json({ code });
});

students.post("/public/activate", limit, async (req, res) => {
  const d = z
    .object({
      learnupId: z.string().trim().toUpperCase(),
      code: z.string().trim(),
      password: z.string().min(8).max(72),
    })
    .parse(req.body);
  const s = await Student.findOneAndUpdate(
    { learnupId: d.learnupId, activationHash: hash(d.code), activationExpires: { $gt: new Date() } },
    { $unset: { activationHash: 1, activationExpires: 1 } },
  );
  if (!s) throw new HttpError(400, "That ID or code is wrong or has expired");
  // Activating again is also how a parent resets a child's password.
  await User.updateOne(
    { learnupId: s.learnupId },
    { name: s.fullName, studentId: s._id, passwordHash: await bcrypt.hash(d.password, 12) },
    { upsert: true },
  );
  res.status(204).end();
});

students.get("/student/me", auth, async (_req, res) => {
  const user = await User.findById(res.locals.userId);
  if (!user?.studentId) throw new HttpError(403, "Student accounts only");
  const sid = String(user.studentId),
    me = await identity(sid);
  if (me.enrolment && !(await School.exists({ _id: me.enrolment.schoolId._id, studentAccounts: true })))
    throw new HttpError(403, "Your school has turned off student logins");
  res.json({
    ...me,
    timetable: (await Classroom.findById(me.enrolment?.classId))?.timetable ?? [],
    exams: (await Classroom.findById(me.enrolment?.classId))?.exams ?? [],
    reports: await reports(sid),
    attendance: await Attendance.find({ studentId: sid }).select("date status -_id").sort({ date: -1 }).limit(60),
    events: me.enrolment
      ? await CalendarEvent.find({
          schoolId: me.enrolment.schoolId._id,
          start: { $gte: new Date().toISOString().slice(0, 10) },
        })
          .sort({ start: 1 })
          .limit(20)
      : [],
  });
});

// Scanned from the ID card: shows only what is printed on it, and whether it is still current.
students.get("/public/verify/:token", limit, async (req, res) => {
  const s = await Student.findOne({ verifyToken: z.string().length(32).parse(String(req.params.token)) });
  if (!s) throw new HttpError(404, "Not a LearnUp student card");
  const e = await Enrolment.findOne({ studentId: s._id, active: true }).populate<{ schoolId: { name: string } }>(
    "schoolId",
    "name logo",
  );
  res.json({ name: s.fullName, learnupId: s.learnupId, school: e?.schoolId.name ?? null });
});

students.get("/me/children/:studentId/class", auth, async (req, res) => {
  const sid = String(req.params.studentId);
  await parentOf(res.locals.userId, sid);
  const e = await Enrolment.findOne({ studentId: sid, active: true });
  const c = await Classroom.findById(e?.classId);
  if (!e || !c) return void res.json({ timetable: [], exams: [], teachers: [] });
  // Only numbers the school has approved are shown.
  const staff = await Membership.find({
    schoolId: e.schoolId,
    userId: { $in: [c.teacherId, ...c.subjects.map((s) => s.teacherId)].filter(Boolean) as any[] },
    whatsapp: { $nin: [null, ""] },
  }).populate<{ userId: { _id: any; name: string } }>("userId", "name");
  res.json({
    timetable: c.timetable,
    exams: c.exams,
    teachers: staff.map((t) => ({ name: t.userId.name, whatsapp: t.whatsapp })),
  });
});

// Records from a school outside LearnUp. They are the parent's copy and are labelled unverified.
students.post("/me/children/:studentId/prior-records", auth, rawFile, async (req, res) => {
  const sid = String(req.params.studentId);
  await parentOf(res.locals.userId, sid);
  const d = z
    .object({ previousSchool: z.string().trim().min(2).max(120), year: z.string().trim().min(2).max(20) })
    .parse(req.query);
  if ((await PriorRecord.countDocuments({ studentId: sid })) >= 20) throw new HttpError(400, "Record limit reached");
  const file = await store(req, "records");
  res.status(201).json(await PriorRecord.create({ ...d, ...file, studentId: sid, parentId: res.locals.userId }));
});
students.get("/schools/:schoolId/prior-records", auth, schoolRole("school_admin", "admissions"), async (req, res) => {
  const enrolled = await Enrolment.find({ schoolId: String(req.params.schoolId), active: true });
  res.json(
    await PriorRecord.find({ studentId: { $in: enrolled.map((e) => e.studentId) } }).populate(
      "studentId",
      "fullName learnupId",
    ),
  );
});
students.get("/prior-records/:rid", auth, async (req, res) => {
  const r = await PriorRecord.findById(id.parse(String(req.params.rid)));
  const e = r && (await Enrolment.findOne({ studentId: r.studentId, active: true }));
  const allowed =
    r &&
    ((await ParentLink.exists({ parentId: res.locals.userId, studentId: r.studentId })) ||
      (e &&
        (await Membership.exists({
          schoolId: e.schoolId,
          userId: res.locals.userId,
          role: { $in: ["school_admin", "admissions"] },
        }))));
  if (!allowed) throw new HttpError(404, "Record not found");
  res.set("Cache-Control", "no-store");
  await send(res, "records", r.fileId as any, r.mime);
});

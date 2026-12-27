import { Router, Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import {
  Application,
  Assessment,
  Attendance,
  Audit,
  Classroom,
  Enrolment,
  Membership,
  ParentLink,
  Remark,
  School,
} from "./models";
import { notifyParents } from "./notify";
import { HttpError, auth, schoolRole } from "./http";

export const academics = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const text = z.string().trim().min(1).max(80);
const lead = schoolRole("school_admin", "management");
const staff = schoolRole("school_admin", "management", "teacher");
const base = "/schools/:schoolId";

const isLead = (schoolId: string, userId: string) =>
  Membership.exists({ schoolId, userId, role: { $in: ["school_admin", "management"] } });

// Teachers reach only classes assigned to them; a subject restricts further to its teacher.
async function classFor(res: Response, schoolId: string, classId: string, subject?: string) {
  const c = await Classroom.findOne({ _id: id.parse(classId), schoolId });
  const me = String(res.locals.userId);
  const mine =
    c &&
    (subject
      ? c.subjects.some((s) => s.name === subject && String(s.teacherId) === me)
      : String(c.teacherId) === me || c.subjects.some((s) => String(s.teacherId) === me));
  if (!c || !(mine || (await isLead(schoolId, me)))) throw new HttpError(403, "You are not assigned to this class");
  return c;
}
const roster = (schoolId: string, classId: string) =>
  Enrolment.find({ schoolId, classId, active: true }).populate("studentId", "fullName learnupId");
async function inClass(schoolId: string, classId: string, ids: string[]) {
  if (
    (await Enrolment.countDocuments({ schoolId, classId, active: true, studentId: { $in: ids } })) !== new Set(ids).size
  )
    throw new HttpError(400, "A student is not in this class");
}

academics.get(`${base}/classes`, auth, staff, async (req, res) => {
  const schoolId = String(req.params.schoolId),
    me = res.locals.userId;
  const lead = !!(await isLead(schoolId, me));
  const classes = await Classroom.find({
    schoolId,
    ...(!lead && { $or: [{ teacherId: me }, { "subjects.teacherId": me }] }),
  }).sort({ year: -1, name: 1 });
  res.json({
    lead,
    classes,
    teachers: lead ? await Membership.find({ schoolId, role: "teacher" }).populate("userId", "name") : [],
    unplaced: lead
      ? await Enrolment.find({ schoolId, active: true, classId: null }).populate("studentId", "fullName")
      : [],
  });
});

academics.post(`${base}/classes`, auth, lead, async (req, res) => {
  const d = z.object({ name: text, year: text, stream: z.string().trim().max(20).optional() }).parse(req.body);
  res.status(201).json(
    await Classroom.create({
      ...d,
      name: d.stream ? `${d.name} ${d.stream}` : d.name,
      schoolId: String(req.params.schoolId),
    }),
  );
});

academics.post(`${base}/classes/:classId/setup`, auth, lead, async (req, res) => {
  const d = z.object({ studentId: id.optional(), teacherId: id.optional(), subject: text.optional() }).parse(req.body);
  const schoolId = String(req.params.schoolId),
    c = await classFor(res, schoolId, String(req.params.classId));
  if (d.teacherId && !(await Membership.exists({ schoolId, userId: d.teacherId, role: "teacher" })))
    throw new HttpError(400, "Not a teacher at this school");
  if (d.studentId)
    await Enrolment.updateOne(
      { schoolId, studentId: d.studentId, active: true },
      { classId: c._id, className: c.name },
    );
  if (d.subject) {
    c.subjects.pull({ name: d.subject });
    c.subjects.push({ name: d.subject, teacherId: d.teacherId });
  } else if (d.teacherId) c.teacherId = d.teacherId as any;
  await c.save();
  res.json(c);
});

academics.get(`${base}/classes/:classId`, auth, staff, async (req, res) => {
  const schoolId = String(req.params.schoolId),
    c = await classFor(res, schoolId, String(req.params.classId));
  const lead = !!(await isLead(schoolId, res.locals.userId));
  res.json({
    terms: (await School.findById(schoolId))!.terms.filter((t) => t.year === c.year),
    class: c,
    lead,
    canRemark: lead || String(c.teacherId) === res.locals.userId,
    students: await roster(schoolId, c.id),
    assessments: await Assessment.find({ classId: c._id }).sort({ createdAt: -1 }),
  });
});

academics.put(`${base}/classes/:classId/attendance`, auth, staff, async (req, res) => {
  const d = z
    .object({
      date: z
        .string()
        .date()
        .refine((v) => v <= new Date().toISOString().slice(0, 10), "Cannot be in the future"),
      marks: z
        .array(z.object({ studentId: id, status: z.enum(["present", "absent", "late", "excused", "early_departure"]) }))
        .min(1)
        .max(200),
    })
    .parse(req.body);
  const schoolId = String(req.params.schoolId),
    c = await classFor(res, schoolId, String(req.params.classId));
  await inClass(
    schoolId,
    c.id,
    d.marks.map((m) => m.studentId),
  );
  await Attendance.bulkWrite(
    d.marks.map((m) => ({
      updateOne: {
        filter: { studentId: m.studentId, date: d.date, schoolId },
        update: { $set: { status: m.status, classId: c._id } },
        upsert: true,
      },
    })) as any,
  );
  for (const m of d.marks)
    if (m.status === "absent" || m.status === "late")
      await notifyParents(
        m.studentId,
        `attendance:${d.date}:${m.status}`,
        "Attendance",
        `Your child was marked ${m.status} on ${d.date}.`,
      );
  await Audit.create({
    actorId: res.locals.userId,
    schoolId,
    action: "attendance.save",
    targetId: `${c.id}:${d.date}`,
  });
  res.status(204).end();
});

academics.post(`${base}/classes/:classId/assessments`, auth, staff, async (req, res) => {
  const d = z
    .object({
      subject: text,
      term: text,
      title: text,
      maxScore: z.coerce.number().positive().max(1000),
      scores: z
        .array(z.object({ studentId: id, score: z.coerce.number().min(0) }))
        .min(1)
        .max(200),
    })
    .parse(req.body);
  if (d.scores.some((s) => s.score > d.maxScore)) throw new HttpError(400, "A score is above the maximum");
  const schoolId = String(req.params.schoolId),
    c = await classFor(res, schoolId, String(req.params.classId), d.subject);
  await inClass(
    schoolId,
    c.id,
    d.scores.map((s) => s.studentId),
  );
  const terms = (await School.findById(schoolId))!.terms;
  if (terms.length && !terms.some((t) => t.year === c.year && t.name === d.term))
    throw new HttpError(400, `Choose a term set up for ${c.year}`);
  res.status(201).json(await Assessment.create({ ...d, schoolId, classId: c._id }));
});

academics.post(`${base}/assessments/:aid/publish`, auth, lead, async (req, res) => {
  const a = await Assessment.findOneAndUpdate(
    { _id: id.parse(String(req.params.aid)), schoolId: String(req.params.schoolId) },
    { published: true },
  );
  if (!a) throw new HttpError(404, "Assessment not found");
  await Audit.create({ actorId: res.locals.userId, schoolId: a.schoolId, action: "results.publish", targetId: a.id });
  for (const s of a.scores)
    await notifyParents(s.studentId, `result:${a.id}`, "New result", `${a.subject}: ${a.title} has been published.`);
  res.status(204).end();
});

academics.put(`${base}/grading`, auth, schoolRole("school_admin"), async (req, res) => {
  const d = z
    .object({
      bands: z
        .array(z.object({ min: z.coerce.number().min(0).max(100), grade: text }))
        .min(1)
        .max(15),
    })
    .parse(req.body);
  await School.updateOne({ _id: String(req.params.schoolId) }, { grading: d.bands.sort((a, b) => b.min - a.min) });
  res.status(204).end();
});

academics.get("/me/children/:studentId/record", auth, async (req, res) => {
  const studentId = id.parse(String(req.params.studentId));
  if (!(await ParentLink.exists({ parentId: res.locals.userId, studentId })))
    throw new HttpError(404, "Child not found");
  const list = await Assessment.find({ published: true, "scores.studentId": studentId })
    .sort({ createdAt: -1 })
    .limit(100);
  const schools = await School.find({ _id: { $in: list.map((a) => a.schoolId) } });
  res.json({
    attendance: await Attendance.find({ studentId }).select("date status -_id").sort({ date: -1 }).limit(60),
    results: list.map((a) => {
      const score = a.scores.find((s) => String(s.studentId) === studentId)!.score!;
      const grade = schools
        .find((s) => s.id === String(a.schoolId))
        ?.grading.find((b) => (score / a.maxScore) * 100 >= b.min!)?.grade;
      return { subject: a.subject, term: a.term, title: a.title, score, maxScore: a.maxScore, grade };
    }),
  });
});

academics.post(`${base}/classes/:classId/timetable`, auth, lead, async (req, res) => {
  const d = z
    .object({
      day: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]),
      start: z.string().regex(/^\d{2}:\d{2}$/),
      subject: text,
    })
    .parse(req.body);
  const c = await classFor(res, String(req.params.schoolId), String(req.params.classId));
  c.timetable.push(d);
  await c.save();
  res.status(201).json(c);
});
academics.delete(`${base}/classes/:classId/timetable/:slot`, auth, lead, async (req, res) => {
  const c = await classFor(res, String(req.params.schoolId), String(req.params.classId));
  c.timetable.pull({ _id: id.parse(String(req.params.slot)) });
  await c.save();
  res.status(204).end();
});
// Corrections: leadership withdraws the results, and the teacher enters them again.
academics.delete(`${base}/assessments/:aid`, auth, lead, async (req, res) => {
  const a = await Assessment.findOneAndDelete({
    _id: id.parse(String(req.params.aid)),
    schoolId: String(req.params.schoolId),
  });
  if (!a) throw new HttpError(404, "Assessment not found");
  await Audit.create({
    actorId: res.locals.userId,
    schoolId: a.schoolId,
    action: `results.withdraw ${JSON.stringify(a.scores)}`,
    targetId: a.id,
  });
  res.status(204).end();
});

academics.put(`${base}/classes/:classId/remarks`, auth, staff, async (req, res) => {
  const d = z.object({ studentId: id, term: text, text: z.string().trim().min(2).max(500) }).parse(req.body);
  const schoolId = String(req.params.schoolId),
    c = await classFor(res, schoolId, String(req.params.classId));
  if (String(c.teacherId) !== res.locals.userId && !(await isLead(schoolId, res.locals.userId)))
    throw new HttpError(403, "Only the class teacher writes remarks");
  await inClass(schoolId, c.id, [d.studentId]);
  await Remark.updateOne({ schoolId, studentId: d.studentId, term: d.term }, { text: d.text }, { upsert: true });
  res.status(204).end();
});

academics.get(`${base}/reports`, auth, lead, async (req, res) => {
  const schoolId = new Types.ObjectId(String(req.params.schoolId));
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const group = (model: any, match: object, by: string) =>
    model.aggregate([
      { $match: { schoolId, ...match } },
      { $group: { _id: by, n: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
  res.json({
    classes: await group(Enrolment, { active: true }, "$className"),
    attendance: await group(Attendance, { date: { $gte: since } }, "$status"),
    applications: await group(Application, {}, "$status"),
    trend: await Attendance.aggregate([
      { $match: { schoolId, date: { $gte: new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10) } } },
      {
        $group: {
          _id: { $substrBytes: ["$date", 0, 7] },
          total: { $sum: 1 },
          here: { $sum: { $cond: [{ $in: ["$status", ["present", "late"]] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    terms: (await School.findById(schoolId))!.terms,
  });
});

academics.post(`${base}/terms`, auth, lead, async (req, res) => {
  const d = z
    .object({ year: text, name: text, start: z.string().date(), end: z.string().date() })
    .refine((t) => t.start < t.end, { path: ["end"], message: "Must be after the start" })
    .parse(req.body);
  const r = await School.updateOne(
    { _id: String(req.params.schoolId), terms: { $not: { $elemMatch: { year: d.year, name: d.name } } } },
    { $push: { terms: d } },
  );
  if (!r.modifiedCount) throw new HttpError(409, "That term already exists");
  res.status(201).end();
});

academics.post(`${base}/classes/:classId/exams`, auth, lead, async (req, res) => {
  const d = z
    .object({ subject: text, date: z.string().date(), start: z.string().regex(/^\d{2}:\d{2}$/), venue: text })
    .parse(req.body);
  const c = await classFor(res, String(req.params.schoolId), String(req.params.classId));
  if (c.exams.some((e) => e.date === d.date && e.start === d.start))
    throw new HttpError(409, "This class already has an exam at that time");
  c.exams.push(d);
  await c.save();
  for (const e of await Enrolment.find({ classId: c._id, active: true }))
    await notifyParents(
      e.studentId,
      `exam:${c.id}:${d.date}:${d.start}`,
      "Exam scheduled",
      `${d.subject}: ${d.date} at ${d.start}, ${d.venue}.`,
    );
  res.status(201).json(c);
});
academics.delete(`${base}/classes/:classId/exams/:exam`, auth, lead, async (req, res) => {
  const c = await classFor(res, String(req.params.schoolId), String(req.params.classId));
  c.exams.pull({ _id: id.parse(String(req.params.exam)) });
  await c.save();
  res.status(204).end();
});

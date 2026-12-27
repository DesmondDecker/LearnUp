import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import {
  Application,
  Assessment,
  Attendance,
  Audit,
  Classroom,
  Enrolment,
  Invitation,
  Invoice,
  Membership,
  ParentLink,
  Payment,
  ROLES,
  School,
  Student,
  Transfer,
  User,
  SchoolCode,
} from "./models";
import { createHash, randomBytes } from "crypto";
import { skip } from "./http";
import { HttpError, auth, platformAdmin, schoolRole } from "./http";
import { phone } from "./auth";

export const schools = Router();
const text = z.string().trim().min(2).max(120);

schools.post("/", auth, async (req, res) => {
  const d = z
    .object({
      name: text,
      district: text,
      town: text,
      code: z.string().trim().toLowerCase().optional(),
      levels: z.array(z.enum(["nursery", "preschool", "kindergarten", "primary", "jss", "sss"])).min(1),
    })
    .parse(req.body);
  const { code = "", ...details } = d;
  const user = (await User.findById(res.locals.userId))!;
  const school = new School(details);
  await mongoose.connection.transaction(async (session) => {
    school.isNew = true;
    // Only Summit staff, or someone holding a code Summit issued for their number, may register a school.
    if (!user.platformAdmin) {
      const used = await SchoolCode.deleteOne(
        { _id: user.phone, hash: createHash("sha256").update(code).digest("hex"), expiresAt: { $gt: new Date() } },
        { session },
      );
      if (!used.deletedCount) throw new HttpError(403, "A registration code from Summit Technologies is needed");
    }
    await school.save({ session });
    await Membership.create([{ schoolId: school._id, userId: res.locals.userId, role: "school_admin" }], { session });
  });
  res.status(201).json(school);
});

schools.get("/mine", auth, async (_req, res) => {
  res.json(await Membership.find({ userId: res.locals.userId }).populate("schoolId", "name town district status logo"));
});

// Each role gets only the numbers it is allowed to see; the rest come back empty.
schools.get("/:schoolId/summary", auth, schoolRole(...ROLES), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const role = (await Membership.findOne({ schoolId, userId: res.locals.userId }))!.role;
  const can = (...r: string[]) => r.includes(role);
  const today = new Date().toISOString().slice(0, 10);
  const [students, waiting, money, marks, transfers] = await Promise.all([
    can("school_admin", "admissions", "management") ? Enrolment.countDocuments({ schoolId, active: true }) : null,
    can("school_admin", "admissions") ? Application.countDocuments({ schoolId, status: "submitted" }) : null,
    can("school_admin", "finance")
      ? Invoice.aggregate([
          { $match: { schoolId: new mongoose.Types.ObjectId(schoolId) } },
          { $group: { _id: null, owed: { $sum: { $subtract: [{ $subtract: ["$amount", "$discount"] }, "$paid"] } } } },
        ])
      : null,
    can("school_admin", "management") ? Attendance.find({ schoolId, date: today }).select("status") : null,
    can("school_admin", "admissions")
      ? Transfer.countDocuments({
          $or: [
            { fromSchoolId: schoolId, status: "requested" },
            { toSchoolId: schoolId, status: "released" },
          ],
        })
      : null,
  ]);
  let setup: [string, string, boolean][] = [];
  if (role === "school_admin") {
    const s = (await School.findById(schoolId))!;
    setup = [
      ["admin", "Describe your school", !!s.about],
      ["classes", "Add a term", s.terms.length > 0],
      ["classes", "Create a class", !!(await Classroom.exists({ schoolId }))],
      ["staff", "Invite a teacher", !!(await Membership.exists({ schoolId, role: "teacher" }))],
    ];
  }
  res.json({
    students,
    waiting,
    transfers,
    owed: money && (money[0]?.owed ?? 0),
    present:
      marks &&
      (marks.length
        ? Math.round((marks.filter((m) => m.status === "present" || m.status === "late").length / marks.length) * 100)
        : -1),
    setup,
  });
});

schools.get("/pending", auth, platformAdmin, async (_req, res) => {
  res.json(await School.find({ status: "pending" }).limit(100));
});

schools.patch("/:schoolId/verify", auth, platformAdmin, async (req, res) => {
  const id = z
    .string()
    .regex(/^[a-f\d]{24}$/i)
    .parse(String(req.params.schoolId));
  const school = await School.findByIdAndUpdate(id, { status: "verified" }, { returnDocument: "after" });
  if (!school) throw new HttpError(404, "School not found");
  await Audit.create({
    actorId: res.locals.userId,
    schoolId: school._id,
    action: "school.verify",
    targetId: school.id,
  });
  res.json(school);
});

schools.get("/:schoolId/members", auth, schoolRole("school_admin", "management"), async (req, res) => {
  res.json(
    await Membership.find({ schoolId: String(req.params.schoolId) })
      .populate("userId", "name phone")
      .sort({ _id: 1 })
      .skip(skip(req))
      .limit(200),
  );
});

schools.put("/:schoolId/members/:mid/whatsapp", auth, schoolRole("school_admin"), async (req, res) => {
  const { whatsapp } = z.object({ whatsapp: z.union([z.literal(""), phone]) }).parse(req.body);
  const m = await Membership.findOneAndUpdate(
    {
      _id: z
        .string()
        .regex(/^[a-f\d]{24}$/i)
        .parse(String(req.params.mid)),
      schoolId: String(req.params.schoolId),
    },
    { whatsapp },
  );
  if (!m) throw new HttpError(404, "Staff member not found");
  res.status(204).end();
});

schools.post("/:schoolId/members", auth, schoolRole("school_admin"), async (req, res) => {
  const d = z.object({ phone, role: z.enum(ROLES) }).parse(req.body);
  const user = await User.findOne({ phone: d.phone });
  if (!user) throw new HttpError(404, "That person must register first");
  const schoolId = String(req.params.schoolId);
  if (await Membership.exists({ schoolId, userId: user._id })) throw new HttpError(409, "Already on your staff");
  const m = await Invitation.create({
    schoolId,
    userId: user._id,
    role: d.role,
    expiresAt: new Date(Date.now() + 14 * 864e5),
  });
  await Audit.create({ actorId: res.locals.userId, schoolId, action: "member.invite", targetId: m.id });
  res.status(201).json(m);
});

schools.get("/invitations/mine", auth, async (_req, res) => {
  res.json(
    await Invitation.find({ userId: res.locals.userId, expiresAt: { $gt: new Date() } }).populate(
      "schoolId",
      "name town",
    ),
  );
});
schools.post("/invitations/:iid/:answer", auth, async (req, res) => {
  const answer = z.enum(["accept", "decline"]).parse(req.params.answer);
  const inv = await Invitation.findOneAndDelete({
    _id: z
      .string()
      .regex(/^[a-f\d]{24}$/i)
      .parse(req.params.iid),
    userId: res.locals.userId,
    expiresAt: { $gt: new Date() },
  });
  if (!inv) throw new HttpError(404, "Invitation not found or expired");
  if (answer === "accept") await Membership.create({ schoolId: inv.schoolId, userId: inv.userId, role: inv.role });
  await Audit.create({
    actorId: res.locals.userId,
    schoolId: inv.schoolId,
    action: `member.${answer}`,
    targetId: inv.id,
  });
  res.status(204).end();
});

// The office can reset parents, students and staff who belong to this school alone.
// Anyone also connected to another school, or with platform rights, has to use LearnUp support.
schools.post("/:schoolId/reset-code", auth, schoolRole("school_admin", "admissions"), async (req, res) => {
  const d = z.object({ phone: z.string() }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  const who = /^\s*LU-/i.test(d.phone) ? { learnupId: d.phone.trim().toUpperCase() } : { phone: phone.parse(d.phone) };
  const user = await User.findOne(who);
  const refuse = () => new HttpError(403, "This account can't be reset by your school. Ask LearnUp support.");
  if (!user || user.platformAdmin || user.disabled) throw refuse();
  const staff = await Membership.find({ userId: user._id });
  const children = user.studentId
    ? [user.studentId]
    : (await ParentLink.find({ parentId: user._id })).map((l) => l.studentId);
  const places = [
    ...staff.map((m) => m.schoolId),
    ...(await Enrolment.find({ studentId: { $in: children }, active: true })).map((e) => e.schoolId),
  ].map(String);
  if (!places.length || places.some((p) => p !== schoolId)) throw refuse();
  const mine = (await Membership.findOne({ schoolId, userId: res.locals.userId }))!.role;
  if (mine !== "school_admin" && staff.length) throw refuse();
  const code = randomBytes(6).toString("hex");
  await User.updateOne(
    { _id: user._id },
    { resetHash: createHash("sha256").update(code).digest("hex"), resetExpires: new Date(Date.now() + 30 * 60_000) },
  );
  await Audit.create({ actorId: res.locals.userId, schoolId, action: "user.reset", targetId: user.id });
  res.json({ code, name: user.name });
});

schools.get("/:schoolId/export/:kind", auth, schoolRole("school_admin", "management", "finance"), async (req, res) => {
  const schoolId = String(req.params.schoolId),
    kind = z.enum(["fees", "payments", "attendance", "results"]).parse(req.params.kind);
  const role = (await Membership.findOne({ schoolId, userId: res.locals.userId }))!.role;
  const money = kind === "fees" || kind === "payments";
  if (role !== "school_admin" && (role === "finance") !== money) throw new HttpError(403, "Forbidden");
  const names = new Map(
    (await Student.find({ _id: { $in: await Enrolment.distinct("studentId", { schoolId }) } })).map((s) => [
      s.id,
      [s.fullName, s.learnupId],
    ]),
  );
  const who = (id: unknown) => names.get(String(id)) ?? ["", ""];
  const le = (c: number) => (c / 100).toFixed(2);
  let rows: unknown[][];
  if (kind === "fees")
    rows = [
      ["Student", "LearnUp ID", "Fee", "Due", "Amount", "Discount", "Paid"],
      ...(await Invoice.find({ schoolId })).map((i) => [
        ...who(i.studentId),
        i.title,
        i.dueDate,
        le(i.amount),
        le(i.discount),
        le(i.paid),
      ]),
    ];
  else if (kind === "payments")
    rows = [
      ["Receipt", "Date", "Method", "Reference", "Amount", "Reversed because"],
      ...(await Payment.find({ schoolId })).map((p) => [
        p.receipt,
        p.createdAt.toISOString().slice(0, 10),
        p.method,
        p.reference,
        le(p.amount),
        p.reversedReason,
      ]),
    ];
  else if (kind === "attendance")
    rows = [
      ["Date", "Student", "LearnUp ID", "Status"],
      ...(await Attendance.find({ schoolId }).sort({ date: 1 })).map((a) => [a.date, ...who(a.studentId), a.status]),
    ];
  else
    rows = [
      ["Term", "Subject", "Assessment", "Student", "LearnUp ID", "Score", "Out of", "Published"],
      ...(await Assessment.find({ schoolId })).flatMap((a) =>
        a.scores.map((s) => [
          a.term,
          a.subject,
          a.title,
          ...who(s.studentId),
          s.score,
          a.maxScore,
          a.published ? "yes" : "no",
        ]),
      ),
    ];
  await Audit.create({ actorId: res.locals.userId, schoolId, action: `export.${kind}`, targetId: schoolId });
  res.json(rows.map((r) => r.map((v) => String(v ?? ""))));
});

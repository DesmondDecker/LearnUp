import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { Application, Bill, Audit, Enrolment, Order, School, SchoolCode, Template, Ticket, User } from "./models";
import { HttpError, auth, platformAdmin, schoolRole } from "./http";
import { notifyUser } from "./notify";
import { phone } from "./auth";

export const platform = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const text = z.string().trim().min(2).max(2000);
const admin = [auth, platformAdmin];
const log = (actorId: string, action: string, targetId: string) => Audit.create({ actorId, action, targetId });

platform.post("/support", auth, async (req, res) => {
  const d = z.object({ subject: text, message: text }).parse(req.body);
  res.status(201).json(await Ticket.create({ ...d, userId: res.locals.userId }));
});
platform.get("/support/mine", auth, async (_req, res) => {
  res.json(await Ticket.find({ userId: res.locals.userId }).sort({ createdAt: -1 }).limit(20));
});

// Counts only: platform staff get no student records here.
platform.get("/platform/overview", ...admin, async (_req, res) => {
  const [users, schools, students, applications, orders] = await Promise.all([
    User.countDocuments(),
    School.countDocuments({ status: "verified" }),
    Enrolment.countDocuments({ active: true }),
    Application.countDocuments(),
    Order.countDocuments(),
  ]);
  res.json({
    counts: { users, schools, students, applications, orders },
    schools: await School.find().select("name town status plan paidUntil").sort({ name: 1 }).limit(500),
    tickets: await Ticket.find({ status: "open" }).populate("userId", "name phone").limit(100),
    audit: await Audit.find().populate("actorId", "name").sort({ createdAt: -1 }).limit(50),
  });
});

platform.post("/platform/schools", ...admin, async (req, res) => {
  const d = z
    .object({
      schoolId: id,
      status: z.enum(["verified", "suspended"]).optional(),
      plan: z.string().trim().max(40).optional(),
      paidUntil: z.string().date().optional(),
      studentLimit: z.coerce.number().int().min(1).optional(),
    })
    .parse(req.body);
  const { schoolId, ...change } = d;
  if (!(await School.findByIdAndUpdate(schoolId, change))) throw new HttpError(404, "School not found");
  await log(res.locals.userId, `school.update ${JSON.stringify(change)}`, schoolId);
  res.status(204).end();
});

platform.post("/platform/users", ...admin, async (req, res) => {
  const d = z.object({ phone, action: z.enum(["disable", "enable", "reset"]) }).parse(req.body);
  const user = await User.findOne({ phone: d.phone });
  if (!user || (user.platformAdmin && d.action !== "enable")) throw new HttpError(404, "No user that can be changed");
  await log(res.locals.userId, `user.${d.action}`, user.id);
  if (d.action !== "reset") {
    await user.set({ disabled: d.action === "disable" }).save();
    return void res.json({});
  }
  // Confirm the caller's identity before giving them this code.
  const code = randomBytes(6).toString("hex");
  await User.updateOne(
    { _id: user._id },
    { resetHash: createHash("sha256").update(code).digest("hex"), resetExpires: new Date(Date.now() + 30 * 60_000) },
  );
  res.json({ code });
});

platform.post("/platform/support/:tid", ...admin, async (req, res) => {
  const { reply } = z.object({ reply: text }).parse(req.body);
  const t = await Ticket.findByIdAndUpdate(id.parse(String(req.params.tid)), { reply, status: "closed" });
  if (!t) throw new HttpError(404, "Request not found");
  await notifyUser(t.userId, `support:${t.id}`, "Support reply", reply);
  res.status(204).end();
});

// Support staff see a school's student list only while that school has allowed it.
platform.post("/schools/:schoolId/support-access", auth, schoolRole("school_admin"), async (req, res) => {
  const { hours } = z.object({ hours: z.coerce.number().int().min(0).max(72) }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  await School.updateOne({ _id: schoolId }, { supportUntil: new Date(Date.now() + hours * 3600_000) });
  await Audit.create({ actorId: res.locals.userId, schoolId, action: `support.allow ${hours}h`, targetId: schoolId });
  res.status(204).end();
});
platform.get("/platform/schools/:sid/students", ...admin, async (req, res) => {
  const schoolId = id.parse(String(req.params.sid));
  if (!(await School.exists({ _id: schoolId, supportUntil: { $gt: new Date() } })))
    throw new HttpError(403, "The school has not allowed support access");
  await Audit.create({ actorId: res.locals.userId, schoolId, action: "support.view", targetId: schoolId });
  res.json(
    await Enrolment.find({ schoolId, active: true })
      .select("className studentId")
      .populate("studentId", "fullName learnupId")
      .limit(500),
  );
});

// Subscription billing: Summit raises a bill, and records the payment reference when the school pays.
platform.get("/schools/:schoolId/bills", auth, schoolRole("school_admin"), async (req, res) => {
  res.json(await Bill.find({ schoolId: String(req.params.schoolId) }).sort({ createdAt: -1 }));
});
platform.post("/platform/bills", ...admin, async (req, res) => {
  const d = z
    .object({
      schoolId: id,
      amount: z.coerce
        .number()
        .positive()
        .max(1e9)
        .transform((v) => Math.round(v * 100)),
      coversUntil: z.string().date(),
    })
    .parse(req.body);
  if (!(await School.exists({ _id: d.schoolId }))) throw new HttpError(404, "School not found");
  const bill = await Bill.create(d);
  await log(res.locals.userId, "bill.create", bill.id);
  res.status(201).json(bill);
});
platform.get("/platform/bills", ...admin, async (_req, res) => {
  res.json(await Bill.find({ reference: null }).populate("schoolId", "name").limit(200));
});
platform.post("/platform/bills/:bid/paid", ...admin, async (req, res) => {
  const { reference } = z.object({ reference: z.string().trim().min(3).max(80) }).parse(req.body);
  const b = await Bill.findOneAndUpdate({ _id: id.parse(String(req.params.bid)), reference: null }, { reference });
  if (!b) throw new HttpError(404, "No unpaid bill found");
  await School.updateOne({ _id: b.schoolId }, { paidUntil: b.coversUntil });
  await log(res.locals.userId, "bill.paid", b.id);
  res.status(204).end();
});

platform.get("/platform/templates", ...admin, async (_req, res) => {
  res.json(await Template.find().sort({ title: 1 }));
});
platform.put("/platform/templates", ...admin, async (req, res) => {
  const d = z
    .object({
      title: text,
      heading: text,
      body: text.refine((v) => v.includes("{message}"), "Keep {message} in the text"),
    })
    .parse(req.body);
  await Template.updateOne({ title: d.title }, d, { upsert: true });
  await log(res.locals.userId, "template.save", d.title);
  res.status(204).end();
});

platform.post("/platform/school-codes", ...admin, async (req, res) => {
  const d = z.object({ phone }).parse(req.body);
  const code = randomBytes(6).toString("hex");
  await SchoolCode.updateOne(
    { _id: d.phone },
    { hash: createHash("sha256").update(code).digest("hex"), expiresAt: new Date(Date.now() + 14 * 864e5) },
    { upsert: true },
  );
  await log(res.locals.userId, "school.code", d.phone);
  res.json({ code, phone: d.phone });
});

import { Router } from "express";
import mongoose from "mongoose";
import { randomBytes } from "crypto";
import { z } from "zod";
import { Audit, Classroom, Enrolment, Invoice, Notification, ParentLink, Payment, PushSub, User } from "./models";
import { skip } from "./http";
import { HttpError, auth, schoolRole } from "./http";
import { notifyParents, pushKey, CATEGORIES } from "./notify";

export const fees = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const finance = schoolRole("school_admin", "finance");
const money = z.coerce
  .number()
  .positive()
  .max(1e9)
  .transform((v) => Math.round(v * 100));
const le = (c: number) => `Le ${(c / 100).toFixed(2)}`;

fees.get("/schools/:schoolId/finance", auth, finance, async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const invoices = await Invoice.find({ schoolId })
    .populate("studentId", "fullName learnupId")
    .sort({ createdAt: -1 })
    .skip(skip(req))
    .limit(50);
  const [totals] = await Invoice.aggregate([
    { $match: { schoolId: new mongoose.Types.ObjectId(schoolId) } },
    { $group: { _id: null, billed: { $sum: { $subtract: ["$amount", "$discount"] } }, paid: { $sum: "$paid" } } },
  ]);
  res.json({
    invoices,
    totals: totals ?? { billed: 0, paid: 0 },
    classes: await Classroom.find({ schoolId }),
    students: await Enrolment.find({ schoolId, active: true }).populate("studentId", "fullName"),
    payments: await Payment.find({ schoolId }).sort({ createdAt: -1 }).limit(100),
  });
});

fees.post("/schools/:schoolId/charges", auth, finance, async (req, res) => {
  const d = z
    .object({
      title: z.string().trim().min(2).max(100),
      amount: money,
      dueDate: z.string().date(),
      classId: id.optional(),
      studentId: id.optional(),
      instalments: z.coerce.number().int().min(1).max(12).default(1),
    })
    .refine((v) => !!v.classId !== !!v.studentId, { path: ["studentId"], message: "Choose one class or one student" })
    .parse(req.body);
  const schoolId = String(req.params.schoolId);
  const list = await Enrolment.find({
    schoolId,
    active: true,
    ...(d.classId ? { classId: d.classId } : { studentId: d.studentId }),
  });
  if (!list.length) throw new HttpError(400, "No enrolled students to charge");
  let created = 0;
  // Instalments are separate monthly invoices; any leftover cents go on the first.
  const n = d.instalments,
    part = Math.floor(d.amount / n);
  for (const e of list)
    for (let i = 0; i < n; i++) {
      const [y, mo, day] = d.dueDate.split("-").map(Number);
      const last = new Date(Date.UTC(y, mo + i, 0)).getUTCDate();
      const dueDate = new Date(Date.UTC(y, mo - 1 + i, Math.min(day, last))).toISOString().slice(0, 10);
      const title = n > 1 ? `${d.title} (${i + 1} of ${n})` : d.title,
        amount = i ? part : d.amount - part * (n - 1);
      const r = await Invoice.updateOne(
        { schoolId, studentId: e.studentId, title, dueDate },
        { $setOnInsert: { amount } },
        { upsert: true },
      );
      if (r.upsertedCount) {
        created++;
        await notifyParents(
          e.studentId,
          `invoice:${r.upsertedId}`,
          "New school fee",
          `${title}: ${le(amount)}, due ${dueDate}.`,
        );
      }
    }
  await Audit.create({ actorId: res.locals.userId, schoolId, action: "fees.charge", targetId: d.title });
  res.status(201).json({ created });
});

fees.post("/schools/:schoolId/invoices/:iid/discount", auth, finance, async (req, res) => {
  const d = z.object({ discount: money, reason: z.string().trim().min(3).max(200) }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  const inv = await Invoice.findOneAndUpdate(
    {
      _id: id.parse(String(req.params.iid)),
      schoolId,
      $expr: { $lte: [d.discount, { $subtract: ["$amount", "$paid"] }] },
    },
    { discount: d.discount, discountReason: d.reason },
  );
  if (!inv) throw new HttpError(400, "Discount is larger than the unpaid amount");
  await Audit.create({ actorId: res.locals.userId, schoolId, action: "fees.discount", targetId: inv.id });
  res.status(204).end();
});

fees.post("/schools/:schoolId/invoices/:iid/payments", auth, finance, async (req, res) => {
  const d = z
    .object({
      amount: money,
      method: z.enum(["cash", "bank", "mobile_money"]),
      reference: z.string().trim().max(80).optional(),
      key: z.string().uuid(),
    })
    .parse(req.body);
  if (d.method !== "cash" && !d.reference) throw new HttpError(400, "Enter the transaction reference");
  const schoolId = String(req.params.schoolId),
    invoiceId = id.parse(String(req.params.iid));
  const before = await Payment.findOne({ schoolId, key: d.key });
  if (before) return void res.json(before);
  const [payment] = await (async () => {
    let made: any[] = [];
    await mongoose.connection.transaction(async (session) => {
      const inv = await Invoice.findOneAndUpdate(
        {
          _id: invoiceId,
          schoolId,
          $expr: { $lte: [{ $add: ["$paid", d.amount] }, { $subtract: ["$amount", "$discount"] }] },
        },
        { $inc: { paid: d.amount } },
        { session },
      );
      if (!inv) throw new HttpError(400, "Amount is more than the balance");
      made = await Payment.create(
        [{ ...d, schoolId, invoiceId, receipt: "RC-" + randomBytes(5).toString("hex").toUpperCase() }],
        { session },
      );
      await Audit.create([{ actorId: res.locals.userId, schoolId, action: "payment.record", targetId: made[0].id }], {
        session,
      });
    });
    return made;
  })();
  const inv = (await Invoice.findById(invoiceId))!;
  await notifyParents(
    inv.studentId,
    `payment:${payment.id}`,
    "Payment recorded",
    `${le(d.amount)} for ${inv.title}. Receipt ${payment.receipt}.`,
  );
  res.status(201).json(payment);
});

// Reverses a wrongly recorded or refunded payment. The original stays on record.
fees.post("/schools/:schoolId/payments/:pid/reverse", auth, finance, async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3).max(200) }).parse(req.body);
  const schoolId = String(req.params.schoolId);
  await mongoose.connection.transaction(async (session) => {
    const p = await Payment.findOneAndUpdate(
      { _id: id.parse(String(req.params.pid)), schoolId, reversedReason: null },
      { reversedReason: reason },
      { session },
    );
    if (!p) throw new HttpError(404, "Payment not found or already reversed");
    await Invoice.updateOne({ _id: p.invoiceId }, { $inc: { paid: -p.amount } }, { session });
    await Audit.create([{ actorId: res.locals.userId, schoolId, action: "payment.reverse", targetId: p.id }], {
      session,
    });
  });
  res.status(204).end();
});

fees.get("/me/children/:studentId/fees", auth, async (req, res) => {
  const studentId = id.parse(String(req.params.studentId));
  if (!(await ParentLink.exists({ parentId: res.locals.userId, studentId })))
    throw new HttpError(404, "Child not found");
  const invoices = await Invoice.find({ studentId }).populate("schoolId", "name").sort({ createdAt: -1 });
  res.json({
    invoices,
    payments: await Payment.find({ invoiceId: { $in: invoices.map((i) => i._id) } }).select(
      "invoiceId amount receipt method reversedReason createdAt",
    ),
  });
});

fees.get("/notifications", auth, async (req, res) => {
  res.json(await Notification.find({ userId: res.locals.userId }).sort({ createdAt: -1 }).skip(skip(req)).limit(50));
});
fees.post("/notifications/read", auth, async (_req, res) => {
  await Notification.updateMany({ userId: res.locals.userId }, { read: true });
  res.status(204).end();
});

// Only the browsers' own push services are accepted, so the server can't be pointed at other addresses.
const endpoint = z
  .string()
  .url()
  .regex(
    /^https:\/\/([\w-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)\//,
  );
fees.get("/push", auth, async (_req, res) => {
  res.json({ key: pushKey, categories: CATEGORIES, muted: (await User.findById(res.locals.userId))!.mutedPush });
});
fees.post("/push", auth, async (req, res) => {
  const d = z.object({ endpoint, keys: z.object({ p256dh: z.string(), auth: z.string() }) }).parse(req.body);
  await PushSub.updateOne({ endpoint: d.endpoint }, { userId: res.locals.userId, keys: d.keys }, { upsert: true });
  res.status(204).end();
});
fees.put("/push/muted", auth, async (req, res) => {
  const { muted } = z.object({ muted: z.array(z.enum(CATEGORIES)) }).parse(req.body);
  await User.updateOne({ _id: res.locals.userId }, { mutedPush: muted });
  res.status(204).end();
});

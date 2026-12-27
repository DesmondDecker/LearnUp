import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Audit, Enrolment, Invoice, Membership, Order, Product, Student, Subscription } from "./models";
import { skip } from "./http";
import { HttpError, auth, platformAdmin, schoolRole } from "./http";
import { endTransport } from "./community";

export const manage = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const reason = z.string().trim().min(3).max(200);
const office = schoolRole("school_admin", "admissions");
const log = (actorId: any, schoolId: any, action: string, targetId: string) =>
  Audit.create({ actorId, schoolId, action, targetId });

manage.delete("/schools/:schoolId/members/:mid", auth, schoolRole("school_admin"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const m = await Membership.findOne({ _id: id.parse(req.params.mid), schoolId });
  if (!m) throw new HttpError(404, "Staff member not found");
  if (m.role === "school_admin" && (await Membership.countDocuments({ schoolId, role: "school_admin" })) === 1)
    throw new HttpError(409, "A school needs at least one administrator");
  await m.deleteOne();
  await log(res.locals.userId, schoolId, `member.remove ${m.role}`, String(m.userId));
  res.status(204).end();
});

manage.get("/schools/:schoolId/students", auth, office, async (req, res) => {
  res.json(
    await Enrolment.find({ schoolId: String(req.params.schoolId), active: true })
      .populate("studentId", "fullName learnupId dateOfBirth")
      .sort({ className: 1, _id: 1 })
      .skip(skip(req))
      .limit(50),
  );
});
manage.patch("/schools/:schoolId/students/:sid", auth, office, async (req, res) => {
  const d = z
    .object({
      fullName: z.string().trim().min(2).max(120).optional(),
      dateOfBirth: z.string().date().optional(),
      reason,
    })
    .parse(req.body);
  const schoolId = String(req.params.schoolId),
    studentId = id.parse(req.params.sid);
  if (!(await Enrolment.exists({ schoolId, studentId, active: true }))) throw new HttpError(404, "Student not found");
  const { reason: why, ...change } = d;
  const before = (await Student.findByIdAndUpdate(studentId, change))!;
  await log(
    res.locals.userId,
    schoolId,
    `student.correct (${why}) was ${before.fullName}, ${before.dateOfBirth}`,
    studentId,
  );
  res.status(204).end();
});
// Leaving without a transfer. History is kept.
manage.post("/schools/:schoolId/students/:sid/withdraw", auth, office, async (req, res) => {
  const d = z.object({ reason }).parse(req.body);
  const schoolId = String(req.params.schoolId),
    studentId = id.parse(req.params.sid);
  await mongoose.connection.transaction(async (session) => {
    const r = await Enrolment.updateOne({ schoolId, studentId, active: true }, { active: false }, { session });
    if (!r.modifiedCount) throw new HttpError(404, "Student not found");
    await endTransport({ schoolId, studentId, open: true }, session);
  });
  await log(res.locals.userId, schoolId, `student.withdraw (${d.reason})`, studentId);
  res.status(204).end();
});

// A wrongly raised fee can be cancelled only while nothing has been paid on it.
manage.delete("/schools/:schoolId/invoices/:iid", auth, schoolRole("school_admin", "finance"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const inv = await Invoice.findOneAndDelete({ _id: id.parse(req.params.iid), schoolId, paid: 0 });
  if (!inv) throw new HttpError(409, "Reverse the payments on this invoice first");
  await log(res.locals.userId, schoolId, `invoice.void ${inv.title} ${inv.amount}`, String(inv.studentId));
  res.status(204).end();
});

manage.post(
  "/schools/:schoolId/subscriptions/:sid/payments/:pid/reverse",
  auth,
  schoolRole("school_admin", "transport"),
  async (req, res) => {
    const d = z.object({ reason }).parse(req.body);
    const schoolId = String(req.params.schoolId);
    const s = await Subscription.findOne({ _id: id.parse(req.params.sid), schoolId }).populate<{
      routeId: { providerId: unknown };
    }>("routeId");
    const p = (s?.payments as any)?.id(id.parse(req.params.pid));
    const own =
      s &&
      (String(s.routeId.providerId) === res.locals.userId ||
        (await Membership.exists({ schoolId, userId: res.locals.userId, role: "school_admin" })));
    if (!s || !p || !own || p.reversed) throw new HttpError(404, "Payment not found or already reversed");
    p.reversed = d.reason;
    await s.save();
    await log(res.locals.userId, schoolId, "transport.payment.reverse", p.id);
    res.status(204).end();
  },
);

manage.get("/platform/sales", auth, platformAdmin, async (_req, res) => {
  const products = await Product.find().select("+supplier +commissionPct");
  const sold = await Order.aggregate([
    { $match: { status: "completed" } },
    { $unwind: "$items" },
    {
      $group: {
        _id: "$items.productId",
        units: { $sum: "$items.quantity" },
        sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } },
      },
    },
  ]);
  res.json(
    sold.map((x) => {
      const p = products.find((q) => q.id === String(x._id));
      return {
        name: p?.name ?? "Removed item",
        supplier: p?.supplier,
        units: x.units,
        sales: x.sales,
        commission: Math.round((x.sales * (p?.commissionPct ?? 0)) / 100),
      };
    }),
  );
});

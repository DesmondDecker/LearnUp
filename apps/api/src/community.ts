import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { CalendarEvent, Enrolment, Invoice, Membership, ParentLink, Route, Subscription } from "./models";
import { HttpError, auth, schoolRole } from "./http";
import { notifyParents, notifyUser } from "./notify";

export const community = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const text = z.string().trim().min(1).max(200);
const lead = schoolRole("school_admin", "management");
const transport = schoolRole("school_admin", "transport");
const today = (plus = 0) => new Date(Date.now() + plus * 864e5).toISOString().slice(0, 10);

async function enrolled(userId: string, studentId: string) {
  if (!(await ParentLink.exists({ parentId: userId, studentId: id.parse(studentId) })))
    throw new HttpError(404, "Child not found");
  const e = await Enrolment.findOne({ studentId, active: true });
  if (!e) throw new HttpError(400, "This child is not currently enrolled");
  return e;
}
async function tell(schoolId: any, key: string, title: string, body: string) {
  for (const e of await Enrolment.find({ schoolId, active: true })) await notifyParents(e.studentId, key, title, body);
}
export async function remind() {
  // notification keys make repeat runs harmless
  const overdue = await Invoice.find({
    dueDate: { $lt: today() },
    $expr: { $gt: [{ $subtract: ["$amount", "$discount"] }, "$paid"] },
  });
  const week = Math.floor(Date.now() / 6048e5); // at most one reminder a week
  for (const i of overdue)
    await notifyParents(i.studentId, `overdue:${i.id}:${week}`, "Fee overdue", `${i.title} was due on ${i.dueDate}.`);
  for (const e of await CalendarEvent.find({ start: today(1) }))
    await tell(e.schoolId, `reminder:${e.id}`, "Tomorrow", e.title);
}
export async function endTransport(filter: object, session: mongoose.ClientSession) {
  for (const s of await Subscription.find(filter).session(session)) {
    if (s.status === "active") await Route.updateOne({ _id: s.routeId }, { $inc: { taken: -1 } }, { session });
    s.status = "ended";
    s.open = false;
    await s.save({ session });
  }
}

community.get("/schools/:schoolId/events", auth, lead, async (req, res) => {
  res.json(await CalendarEvent.find({ schoolId: String(req.params.schoolId) }).sort({ start: 1 }));
});
community.post("/schools/:schoolId/events", auth, lead, async (req, res) => {
  const d = z
    .object({
      title: text,
      type: z.enum(["term", "exam", "holiday", "meeting", "sports", "cultural", "orientation", "deadline", "other"]),
      start: z.string().date(),
      details: text.optional(),
    })
    .parse(req.body);
  const e = await CalendarEvent.create({ ...d, schoolId: String(req.params.schoolId) });
  await tell(e.schoolId, `event:${e.id}`, "New school date", `${e.title}: ${e.start}`);
  res.status(201).json(e);
});
community.delete("/schools/:schoolId/events/:eid", auth, lead, async (req, res) => {
  const e = await CalendarEvent.findOneAndDelete({
    _id: id.parse(String(req.params.eid)),
    schoolId: String(req.params.schoolId),
  });
  if (!e) throw new HttpError(404, "Event not found");
  await tell(e.schoolId, `event-cancel:${e.id}`, "School date cancelled", `${e.title} on ${e.start}`);
  res.status(204).end();
});
community.get("/me/children/:studentId/events", auth, async (req, res) => {
  const e = await enrolled(res.locals.userId, String(req.params.studentId));
  res.json(
    await CalendarEvent.find({ schoolId: e.schoolId, start: { $gte: today() } })
      .sort({ start: 1 })
      .limit(50),
  );
});

// A school admin approves a provider by adding them as staff with the transport role.
community.get("/schools/:schoolId/transport", auth, transport, async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const admin = !!(await Membership.exists({ schoolId, userId: res.locals.userId, role: "school_admin" }));
  const routes = await Route.find({ schoolId, ...(!admin && { providerId: res.locals.userId }) });
  res.json({
    admin,
    routes,
    providers: admin ? await Membership.find({ schoolId, role: "transport" }).populate("userId", "name") : [],
    subscriptions: await Subscription.find({ routeId: { $in: routes.map((r) => r._id) }, open: true })
      .populate("studentId", "fullName")
      .populate("parentId", "name phone"),
  });
});
community.post("/schools/:schoolId/routes", auth, schoolRole("school_admin"), async (req, res) => {
  const d = z
    .object({
      providerId: id,
      name: text,
      pickup: text,
      dropoff: text,
      time: text,
      seats: z.coerce.number().int().min(1).max(200),
      price: z.coerce.number().min(0).max(1e9),
    })
    .parse(req.body);
  if (!(await Membership.exists({ schoolId: String(req.params.schoolId), userId: d.providerId, role: "transport" })))
    throw new HttpError(400, "Not an approved provider");
  res
    .status(201)
    .json(await Route.create({ ...d, price: Math.round(d.price * 100), schoolId: String(req.params.schoolId) }));
});

community.get("/me/children/:studentId/transport", auth, async (req, res) => {
  const e = await enrolled(res.locals.userId, String(req.params.studentId));
  res.json({
    routes: await Route.find({ schoolId: e.schoolId }).select("-providerId"),
    subscriptions: await Subscription.find({ studentId: e.studentId, parentId: res.locals.userId, open: true }),
  });
});
community.post("/me/children/:studentId/transport", auth, async (req, res) => {
  const e = await enrolled(res.locals.userId, String(req.params.studentId));
  const route = await Route.findOne({ _id: id.parse(req.body?.routeId), schoolId: e.schoolId });
  if (!route) throw new HttpError(404, "Route not found");
  const s = await Subscription.create({
    schoolId: e.schoolId,
    routeId: route._id,
    studentId: e.studentId,
    parentId: res.locals.userId,
  });
  await notifyUser(route.providerId, `apply:${s.id}`, "Transport application", `New application for ${route.name}.`);
  res.status(201).json(s);
});
community.post("/transport/:sid/cancel", auth, async (req, res) => {
  await mongoose.connection.transaction((session) =>
    endTransport({ _id: id.parse(String(req.params.sid)), parentId: res.locals.userId, open: true }, session),
  );
  res.status(204).end();
});

community.post("/schools/:schoolId/subscriptions/:sid", auth, transport, async (req, res) => {
  const d = z
    .object({
      action: z.enum(["approve", "decline", "picked_up", "dropped_off", "payment"]),
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
      amount: z.coerce.number().positive().optional(),
    })
    .parse(req.body);
  const schoolId = String(req.params.schoolId),
    me = res.locals.userId;
  const s = await Subscription.findOne({ _id: id.parse(String(req.params.sid)), schoolId, open: true });
  const route = s && (await Route.findById(s.routeId));
  if (
    !s ||
    !route ||
    !(String(route.providerId) === me || (await Membership.exists({ schoolId, userId: me, role: "school_admin" })))
  )
    throw new HttpError(404, "Not found");
  if ((d.action === "approve" || d.action === "decline") !== (s.status === "applied"))
    throw new HttpError(409, "Not allowed at this stage");
  if (d.action === "approve")
    await mongoose.connection.transaction(async (session) => {
      const seat = await Route.updateOne(
        { _id: route._id, $expr: { $lt: ["$taken", "$seats"] } },
        { $inc: { taken: 1 } },
        { session },
      );
      if (!seat.modifiedCount) throw new HttpError(409, "No seats left");
      const moved = await Subscription.updateOne({ _id: s._id, status: "applied" }, { status: "active" }, { session });
      if (!moved.modifiedCount) throw new HttpError(409, "Already handled");
    });
  else if (d.action === "decline") await s.set({ status: "declined", open: false }).save();
  else if (d.action === "payment") {
    if (!d.month || !d.amount) throw new HttpError(400, "Enter the month and amount");
    s.payments.push({ month: d.month, amount: Math.round(d.amount * 100) });
    await s.save();
  } else {
    s.boarding.push({ date: today(), event: d.action });
    await s.save();
  }
  await notifyUser(
    s.parentId,
    `transport:${s.id}:${d.action}:${d.action === "payment" ? s.payments.length : today()}`,
    "Transport",
    `${route.name}: ${d.action.replace("_", " ")}.`,
  );
  res.status(204).end();
});

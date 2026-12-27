import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Audit, Checklist, Classroom, Enrolment, Order, ParentLink, Product, RequirementList } from "./models";
import { skip } from "./http";
import { HttpError, auth, platformAdmin, schoolRole } from "./http";
import { notifyParents, notifyUser } from "./notify";

export const shop = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const text = z.string().trim().min(1).max(120);
const cents = z.coerce
  .number()
  .positive()
  .max(1e9)
  .transform((v) => Math.round(v * 100));
const count = z.coerce.number().int().min(1).max(500);
const lead = schoolRole("school_admin", "management");
const lists = "/schools/:schoolId/lists";

async function child(userId: string, studentId: string) {
  if (!(await ParentLink.exists({ parentId: userId, studentId: id.parse(studentId) })))
    throw new HttpError(404, "Child not found");
}

shop.get(lists, auth, lead, async (req, res) => {
  const schoolId = String(req.params.schoolId);
  res.json({
    lists: await RequirementList.find({ schoolId }).sort({ createdAt: -1 }),
    classes: await Classroom.find({ schoolId }),
    products: await Product.find().sort({ name: 1 }),
  });
});
shop.post(lists, auth, lead, async (req, res) => {
  const d = z.object({ classId: id, term: text }).parse(req.body);
  if (!(await Classroom.exists({ _id: d.classId, schoolId: String(req.params.schoolId) })))
    throw new HttpError(404, "Class not found");
  res.status(201).json(await RequirementList.create({ ...d, schoolId: String(req.params.schoolId) }));
});

async function change(schoolId: any, listId: string, update: object) {
  const l = await RequirementList.findOneAndUpdate(
    { _id: id.parse(listId), schoolId, status: { $ne: "archived" } },
    update,
    { returnDocument: "after" },
  );
  if (!l) throw new HttpError(404, "List not found or archived");
  return l;
}
shop.post(`${lists}/:lid/items`, auth, lead, async (req, res) => {
  const d = z
    .object({ name: text, quantity: count, price: cents.optional(), note: text.optional(), productId: id.optional() })
    .parse(req.body);
  res.status(201).json(await change(String(req.params.schoolId), String(req.params.lid), { $push: { items: d } }));
});
shop.delete(`${lists}/:lid/items/:itemId`, auth, lead, async (req, res) => {
  res.json(
    await change(String(req.params.schoolId), String(req.params.lid), {
      $pull: { items: { _id: id.parse(String(req.params.itemId)) } },
    }),
  );
});
shop.post(`${lists}/:lid/status`, auth, lead, async (req, res) => {
  const { status } = z.object({ status: z.enum(["published", "archived"]) }).parse(req.body);
  const l = await change(String(req.params.schoolId), String(req.params.lid), { status });
  if (status === "published")
    for (const e of await Enrolment.find({ classId: l.classId, active: true }))
      await notifyParents(e.studentId, `list:${l.id}`, "Term requirements", `The ${l.term} list is ready.`);
  await Audit.create({ actorId: res.locals.userId, schoolId: l.schoolId, action: `list.${status}`, targetId: l.id });
  res.json(l);
});

shop.get("/me/children/:studentId/lists", auth, async (req, res) => {
  const studentId = String(req.params.studentId);
  await child(res.locals.userId, studentId);
  const e = await Enrolment.findOne({ studentId, active: true });
  const found = e?.classId ? await RequirementList.find({ classId: e.classId, status: "published" }) : [];
  const ticks = await Checklist.find({ userId: res.locals.userId, studentId });
  res.json(found.map((l) => ({ ...l.toObject(), done: ticks.find((t) => String(t.listId) === l.id)?.done ?? [] })));
});
shop.put("/me/children/:studentId/lists/:lid/items/:itemId", auth, async (req, res) => {
  const { done } = z.object({ done: z.boolean() }).parse(req.body);
  const studentId = String(req.params.studentId),
    itemId = id.parse(String(req.params.itemId));
  await child(res.locals.userId, studentId);
  const e = await Enrolment.findOne({ studentId, active: true });
  const l = await RequirementList.findOne({
    _id: id.parse(String(req.params.lid)),
    classId: e?.classId,
    status: "published",
    "items._id": itemId,
  });
  if (!l) throw new HttpError(404, "Item not found");
  await Checklist.updateOne(
    { userId: res.locals.userId, studentId, listId: l._id },
    done ? { $addToSet: { done: itemId } } : { $pull: { done: itemId } },
    { upsert: true },
  );
  res.status(204).end();
});

shop.get("/products", auth, async (req, res) => {
  const q = String(req.query.q ?? "")
    .slice(0, 60)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  res.json(
    await Product.find(q ? { $or: [{ name: new RegExp(q, "i") }, { category: new RegExp(q, "i") }] } : {})
      .sort({ name: 1 })
      .skip(skip(req))
      .limit(100),
  );
});
shop.post("/platform/products", auth, platformAdmin, async (req, res) => {
  const d = z
    .object({
      name: text,
      category: text,
      price: cents,
      stock: z.coerce.number().int().min(0),
      supplier: text.optional(),
      commissionPct: z.coerce.number().min(0).max(100).optional(),
    })
    .parse(req.body);
  res.status(201).json(await Product.create(d));
});

shop.post("/platform/products/:pid/restock", auth, platformAdmin, async (req, res) => {
  const { quantity } = z.object({ quantity: count }).parse(req.body);
  const p = await Product.findByIdAndUpdate(
    id.parse(String(req.params.pid)),
    { $inc: { stock: quantity } },
    { returnDocument: "after" },
  );
  if (!p) throw new HttpError(404, "Item not found");
  res.json(p);
});

shop.patch("/platform/products/:pid", auth, platformAdmin, async (req, res) => {
  const d = z.object({ name: text.optional(), category: text.optional(), price: cents.optional() }).parse(req.body);
  const p = await Product.findByIdAndUpdate(id.parse(String(req.params.pid)), d, { returnDocument: "after" });
  if (!p) throw new HttpError(404, "Item not found");
  res.json(p);
});

// Prices and stock come from the database, never from the client.
shop.post("/orders", auth, async (req, res) => {
  const d = z
    .object({
      studentId: id,
      fulfilment: z.enum(["collection", "delivery"]),
      address: z.string().trim().max(200).optional(),
      items: z
        .array(z.object({ productId: id, quantity: count }))
        .min(1)
        .max(40),
    })
    .refine((v) => v.fulfilment === "collection" || !!v.address, {
      path: ["address"],
      message: "Required for delivery",
    })
    .parse(req.body);
  await child(res.locals.userId, d.studentId);
  let order: unknown;
  await mongoose.connection.transaction(async (session) => {
    const items = [];
    for (const i of d.items) {
      const p = await Product.findOneAndUpdate(
        { _id: i.productId, stock: { $gte: i.quantity } },
        { $inc: { stock: -i.quantity } },
        { session },
      );
      if (!p) throw new HttpError(409, "An item is out of stock");
      items.push({ productId: p._id, name: p.name, price: p.price, quantity: i.quantity });
    }
    [order] = await Order.create(
      [{ ...d, userId: res.locals.userId, items, total: items.reduce((t, i) => t + i.price * i.quantity, 0) }],
      { session },
    );
  });
  res.status(201).json(order);
});
shop.get("/orders/mine", auth, async (_req, res) => {
  res.json(await Order.find({ userId: res.locals.userId }).sort({ createdAt: -1 }).limit(50));
});
shop.post("/orders/:oid/cancel", auth, async (req, res) => {
  await move({ _id: id.parse(String(req.params.oid)), userId: res.locals.userId, status: "placed" }, "cancelled");
  res.status(204).end();
});
shop.post("/orders/:oid/return", auth, async (req, res) => {
  await move(
    { _id: id.parse(String(req.params.oid)), userId: res.locals.userId, status: "completed" },
    "return_requested",
  );
  res.status(204).end();
});
shop.get("/platform/orders", auth, platformAdmin, async (_req, res) => {
  res.json(
    await Order.find({ status: { $in: ["placed", "ready", "return_requested"] } })
      .populate("userId", "name phone")
      .limit(200),
  );
});
shop.post("/platform/orders/:oid/status", auth, platformAdmin, async (req, res) => {
  const { status } = z.object({ status: z.enum(["ready", "completed", "cancelled", "returned"]) }).parse(req.body);
  await move(
    {
      _id: id.parse(String(req.params.oid)),
      status: {
        $in:
          status === "ready"
            ? ["placed"]
            : status === "returned"
              ? ["return_requested"]
              : status === "completed"
                ? ["placed", "ready", "return_requested"]
                : ["placed", "ready"],
      },
    },
    status,
  );
  res.status(204).end();
});

async function move(filter: object, status: string) {
  let found: InstanceType<typeof Order> | null = null;
  await mongoose.connection.transaction(async (session) => {
    found = await Order.findOneAndUpdate(filter, { status }, { session, returnDocument: "after" });
    if (!found) throw new HttpError(404, "Order not found or can no longer be changed");
    if (status === "cancelled" || status === "returned")
      for (const i of found.items)
        await Product.updateOne({ _id: i.productId }, { $inc: { stock: i.quantity } }, { session });
  });
  const o = found!;
  if (status === "completed") {
    // a collected or delivered purchase ticks the matching checklist items
    const e = await Enrolment.findOne({ studentId: o.studentId, active: true });
    for (const l of await RequirementList.find({ classId: e?.classId, status: "published" })) {
      const done = l.items
        .filter((x) => o.items.some((i) => String(i.productId) === String(x.productId) && i.quantity! >= x.quantity!))
        .map((x) => x._id);
      if (done.length)
        await Checklist.updateOne(
          { userId: o.userId, studentId: o.studentId, listId: l._id },
          { $addToSet: { done: { $each: done } } },
          { upsert: true },
        );
    }
  }
  await notifyUser(
    o.userId,
    `order:${o.id}:${status}`,
    "Order update",
    `Your order is now: ${status.replace("_", " ")}.`,
  );
}

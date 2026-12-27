import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { Device, Notification, PushSub, User } from "./models";
import { HttpError, auth } from "./http";
import { category } from "./notify";

export const devices = Router();
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

// The token can only ask "what is new". It cannot read records or change anything.
devices.post("/push/device", auth, async (req, res) => {
  const { deviceId } = z.object({ deviceId: z.string().uuid() }).parse(req.body);
  const token = randomBytes(32).toString("hex");
  await Device.updateOne(
    { userId: res.locals.userId, deviceId },
    { $set: { tokenHash: hash(token) }, $setOnInsert: { checkedAt: new Date() } },
    { upsert: true },
  );
  res.json({ token });
});

devices.get("/device/alerts", async (req, res) => {
  const d = await Device.findOne({ tokenHash: hash(String(req.get("x-device-token") ?? "")) });
  const user = d && (await User.findById(d.userId).select("disabled mutedPush"));
  if (!d || !user || user.disabled) throw new HttpError(401, "Unknown device");
  const now = new Date();
  const fresh = await Notification.find({ userId: d.userId, read: false, createdAt: { $gt: d.checkedAt, $lte: now } })
    .select("title")
    .limit(20);
  await Device.updateOne({ _id: d._id }, { checkedAt: now });
  // Titles only: lock screens must not reveal anything about a child.
  res.json({ titles: fresh.map((n) => n.title).filter((t) => !user.mutedPush.includes(category(t))) });
});

devices.post("/push/forget", auth, async (req, res) => {
  const d = z
    .object({ endpoint: z.string().max(1000).optional(), deviceId: z.string().max(40).optional() })
    .parse(req.body);
  if (d.endpoint) await PushSub.deleteOne({ userId: res.locals.userId, endpoint: d.endpoint });
  if (d.deviceId) await Device.deleteOne({ userId: res.locals.userId, deviceId: d.deviceId });
  res.status(204).end();
});

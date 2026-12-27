import webpush from "web-push";
import { Notification, ParentLink, PushSub, Template, User } from "./models";

export const pushKey = process.env.VAPID_PUBLIC_KEY ?? "";
if (pushKey) webpush.setVapidDetails(process.env.VAPID_SUBJECT!, pushKey, process.env.VAPID_PRIVATE_KEY!);
export const CATEGORIES = ["attendance", "results", "fees", "transport", "other"] as const;
export const category = (t: string) =>
  t === "Attendance"
    ? "attendance"
    : t === "New result"
      ? "results"
      : /fee|Payment/.test(t)
        ? "fees"
        : t === "Transport"
          ? "transport"
          : "other";

// Lock-screen text is generic: it must not reveal anything about a child.
async function push(userId: any, key: string, title: string) {
  if (!pushKey || (await User.exists({ _id: userId, mutedPush: category(title) }))) return;
  for (const s of await PushSub.find({ userId })) {
    const status = await deliver(s, JSON.stringify({ title: "LearnUp", body: `New alert: ${title}` }));
    await Notification.updateOne({ userId, key }, { push: status });
  }
}

// Busy or failing push services are retried; a subscription the browser has dropped is removed.
async function deliver(s: any, payload: string) {
  for (const wait of [1000, 5000, 0]) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 86400, timeout: 10000 });
      return "sent";
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await s.deleteOne();
        return "removed";
      }
      if (!wait || (e.statusCode && e.statusCode < 500 && e.statusCode !== 429)) {
        console.error("push", e.statusCode ?? e.message);
        break;
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  return "failed";
}

// The key makes a notice unique, so saving the same thing twice never alerts twice. A failed notice never fails the action.
export async function notifyUser(userId: any, key: string, title: string, body: string) {
  const t = await Template.findOne({ title }).catch(() => null);
  const r = await Notification.updateOne(
    { userId, key },
    { $setOnInsert: { title: t?.heading ?? title, body: t ? t.body.replace("{message}", body) : body } },
    { upsert: true },
  ).catch(console.error);
  if (r?.upsertedCount) void push(userId, key, title).catch(console.error);
}
export async function notifyParents(studentId: any, key: string, title: string, body: string) {
  for (const l of await ParentLink.find({ studentId }))
    await notifyUser(l.parentId, `${studentId}:${key}`, title, body);
}

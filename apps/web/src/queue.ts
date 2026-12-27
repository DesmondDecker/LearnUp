import { api, saved } from "./api";

// Attendance saved without a connection waits here and is sent when the phone is online again.
// Each entry remembers who made it, so it is never sent under someone else's account.
type Entry = { by: string; path: string; body: { date: string } };
const read = (): Entry[] => JSON.parse(localStorage.getItem("queue") ?? "[]");
const write = (q: Entry[]) => {
  localStorage.setItem("queue", JSON.stringify(q));
  dispatchEvent(new Event("queue"));
};
const me = () => saved<{ phone: string }>("/auth/me")?.phone ?? "";
export const waiting = () => read().filter((e) => e.by === me()).length;

export async function sendOrKeep(path: string, body: { date: string }) {
  try {
    await api(path, "PUT", body);
    return "Attendance saved.";
  } catch (e) {
    if (!(e as Error).message.startsWith("No connection")) throw e;
    write([
      ...read().filter((x) => !(x.path === path && x.body.date === body.date && x.by === me())),
      { by: me(), path, body },
    ]);
    return "No signal. Saved on this phone and will send when you’re back online.";
  }
}

let busy = false;
export async function flush() {
  if (busy) return;
  busy = true;
  try {
    for (const entry of read().filter((e) => e.by === me())) {
      try {
        await api(entry.path, "PUT", entry.body);
      } catch (e) {
        if ((e as Error).message.startsWith("No connection") || /Sign in|Session/.test((e as Error).message)) break;
        alert(`Attendance for ${entry.body.date} was refused: ${(e as Error).message}`);
      }
      write(read().filter((x) => JSON.stringify(x) !== JSON.stringify(entry)));
    }
  } finally {
    busy = false;
  }
}

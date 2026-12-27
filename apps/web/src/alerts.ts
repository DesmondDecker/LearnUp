import { registerPlugin } from "@capacitor/core";
import { api, BASE, native } from "./api";

const Alerts = registerPlugin<{ start(o: { url: string; token: string }): Promise<void>; stop(): Promise<void> }>(
  "Alerts",
);

export async function startAlerts() {
  if (!native) {
    // Signing out removes this device on the server, so register it again if alerts were turned on here.
    if (localStorage.getItem("push") && Notification.permission === "granted") {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) await api("/push", "POST", sub.toJSON());
    }
    return;
  }
  let deviceId = localStorage.getItem("device");
  if (!deviceId) localStorage.setItem("device", (deviceId = crypto.randomUUID()));
  const { token } = await api("/push/device", "POST", { deviceId });
  await Alerts.start({ url: `${BASE}/device/alerts`, token });
}
export const stopAlerts = () => (native ? Alerts.stop() : Promise.resolve());

// Called while still signed in. A failure must never block signing out.
export async function forgetDevice() {
  try {
    if (native)
      return void (await api("/push/forget", "POST", { deviceId: localStorage.getItem("device") ?? undefined }));
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription();
    if (sub) await api("/push/forget", "POST", { endpoint: sub.endpoint });
  } catch (e) {
    console.error(e);
  }
}

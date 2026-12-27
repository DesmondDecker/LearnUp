import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";

export const native = Capacitor.isNativePlatform();
export const BASE = (import.meta.env.VITE_API_URL ?? "") + "/api/v1";
let token = "";
let refreshing: Promise<boolean> | null = null;

const send = (path: string, method: string, body?: unknown) =>
  fetch(BASE + path, {
    method,
    credentials: native ? "omit" : "same-origin",
    headers: {
      "Content-Type": body instanceof Blob ? body.type : "application/json",
      ...(native && { "X-Client": "app" }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
  });

async function keep(data: { accessToken: string; refreshToken?: string }) {
  token = data.accessToken;
  if (native && data.refreshToken) await SecureStorage.set("refresh", data.refreshToken);
}

// One refresh at a time, across tabs too: a reused refresh token ends the session.
export function refresh() {
  const run = async () => {
    const r = await send("/auth/refresh", "POST", native ? { refresh: await SecureStorage.get("refresh") } : undefined);
    token = "";
    if (r.ok) await keep(await r.json());
    return r.ok;
  };
  refreshing ??= (navigator.locks ? navigator.locks.request("refresh", run) : run()).finally(
    () => (refreshing = null),
  ) as Promise<boolean>;
  return refreshing;
}

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  let r = await send(path, method, body).catch(() => {
    throw new Error("No connection. Check your internet and try again.");
  });
  if (r.status === 401 && !path.startsWith("/auth/") && (await refresh())) r = await send(path, method, body);
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok)
    throw new Error(
      data?.fields
        ? Object.entries(data.fields)
            .map(([k, v]) => `${k}: ${v}`)
            .join(". ")
        : (data?.error ?? "Request failed"),
    );
  if (data?.accessToken) await keep(data);
  return data;
}
export async function download(path: string) {
  let r = await send(path, "GET");
  if (r.status === 401 && (await refresh())) r = await send(path, "GET");
  if (!r.ok) throw new Error("Could not open the document");
  return r.blob();
}
export async function signOut() {
  await api("/auth/logout", "POST", native ? { refresh: await SecureStorage.get("refresh") } : undefined);
  forget();
  if (native) await SecureStorage.remove("refresh");
  token = "";
}

// Saved copies make screens open instantly and stay readable offline. They are cleared on sign-out.
// Health notes and applications are never saved.
const KEY = "lu:";
const private_ = /applications|support|platform|prior-records|push/;
export const saved = <T>(path: string): T | undefined => {
  try {
    return JSON.parse(localStorage.getItem(KEY + path)!) ?? undefined;
  } catch {
    return undefined;
  }
};
export const save = (path: string, data: unknown) => {
  if (private_.test(path)) return;
  try {
    localStorage.setItem(KEY + path, JSON.stringify(data));
  } catch {
    /* storage full */
  }
};
export const forget = () =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(KEY))
    .forEach((k) => localStorage.removeItem(k));

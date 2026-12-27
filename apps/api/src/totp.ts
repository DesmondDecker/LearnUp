import { createHmac, randomBytes } from "crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newSecret = () => [...randomBytes(32)].map((b) => B32[b & 31]).join("");

// RFC 6238, as used by Google Authenticator and similar apps.
export function totp(secret: string, step = Math.floor(Date.now() / 30_000)) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(counter).digest(),
    o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export function matchStep(secret: string, code: string) {
  const now = Math.floor(Date.now() / 30_000);
  return [now - 1, now, now + 1].find((s) => totp(secret, s) === code);
}

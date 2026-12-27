import { createHash, randomInt } from "crypto";
import { Otp } from "./models";
import { HttpError } from "./http";

// WhatsApp Cloud API. Verification switches on once these are set.
export const whatsappOn = () =>
  !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID && process.env.WHATSAPP_TEMPLATE);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function sendCode(phone: string) {
  if (!whatsappOn()) throw new HttpError(503, "WhatsApp verification is not set up");
  const code = String(randomInt(100000, 1000000));
  await Otp.updateOne(
    { _id: phone },
    { hash: hash(code), tries: 0, expiresAt: new Date(Date.now() + 10 * 60_000) },
    { upsert: true },
  );
  const text = [{ type: "text", text: code }];
  const r = await fetch(
    `${process.env.WHATSAPP_API ?? "https://graph.facebook.com/v23.0"}/${process.env.WHATSAPP_PHONE_ID}/messages`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: phone.slice(1),
        type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE,
          language: { code: process.env.WHATSAPP_LANG ?? "en_US" },
          components: [
            { type: "body", parameters: text },
            { type: "button", sub_type: "url", index: "0", parameters: text },
          ],
        },
      }),
    },
  );
  if (!r.ok) {
    console.error("WhatsApp", r.status, await r.text());
    throw new HttpError(502, "The code could not be sent. Try again shortly.");
  }
}

export async function useCode(phone: string, code = "") {
  const o = await Otp.findOneAndUpdate(
    { _id: phone, expiresAt: { $gt: new Date() }, tries: { $lt: 5 } },
    { $inc: { tries: 1 } },
  );
  if (!o || o.hash !== hash(code)) return false;
  await o.deleteOne();
  return true;
}

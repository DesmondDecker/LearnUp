// WhatsApp verification (against a local stand-in for Meta) and file encryption.
import assert from "node:assert/strict";
import http from "node:http";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { spawn } from "node:child_process";

const sent = [];
const meta = http
  .createServer((req, res) => {
    let body = "";
    req
      .on("data", (d) => (body += d))
      .on("end", () => {
        sent.push(JSON.parse(body));
        res.end("{}");
      });
  })
  .listen(4997);
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = db.getUri("secure");
const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: {
    ...process.env,
    MONGODB_URI: uri,
    JWT_SECRET: "x".repeat(40),
    WEB_ORIGIN: "http://localhost:5173",
    PORT: "4996",
    FILE_KEY: "ab".repeat(32),
    WHATSAPP_TOKEN: "t",
    WHATSAPP_PHONE_ID: "1",
    WHATSAPP_TEMPLATE: "otp",
    WHATSAPP_API: "http://localhost:4997",
  },
});
const post = (path, body, headers = { "Content-Type": "application/json" }) =>
  fetch(`http://localhost:4996/api/v1${path}`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const lastCode = () => sent.at(-1).template.components[0].parameters[0].text;
try {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch("http://localhost:4996/health");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  const who = { name: "Verified Parent", phone: "076123123", password: "password123", acceptTerms: true };
  assert.equal((await post("/auth/register", who)).status, 400);
  assert.equal((await post("/auth/code", { phone: who.phone })).status, 204);
  assert.equal(sent[0].to, "23276123123");
  assert.equal((await post("/auth/register", { ...who, code: "000000" })).status, 400);
  const ok = await post("/auth/register", { ...who, code: lastCode() });
  assert.equal(ok.status, 201);
  await post("/auth/code", { phone: who.phone });
  const reset = { phone: who.phone, code: lastCode(), password: "newpassword1" };
  assert.equal((await post("/auth/reset-whatsapp", reset)).status, 204);
  assert.equal((await post("/auth/reset-whatsapp", reset)).status, 400);
  assert.equal((await post("/auth/login", { phone: who.phone, password: "newpassword1" })).status, 200);

  // an upload is unreadable in the database and intact when downloaded
  await mongoose.connect(uri);
  const token = (await ok.json()).accessToken;
  const users = mongoose.connection.collection("users");
  await users.updateOne({}, { $set: { platformAdmin: true } });
  const auth = { Authorization: `Bearer ${token}` };
  const item = await (
    await post(
      "/platform/products",
      { name: "Bag", category: "Bags", price: 1, stock: 1 },
      { ...auth, "Content-Type": "application/json" },
    )
  ).json();
  const picture = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
  assert.equal(
    (
      await fetch(`http://localhost:4996/api/v1/platform/products/${item._id}/image`, {
        method: "PUT",
        headers: { ...auth, "Content-Type": "image/jpeg" },
        body: picture,
      })
    ).status,
    204,
  );
  const chunk = await mongoose.connection.collection("photos.chunks").findOne();
  assert.equal(Buffer.from(chunk.data.buffer).subarray(0, 4).toString(), "LUE1");
  const { image } = await mongoose.connection.collection("products").findOne();
  assert.deepEqual(
    new Uint8Array(await (await fetch(`http://localhost:4996/api/v1/public/photos/${image}`)).arrayBuffer()),
    picture,
  );
  console.log("WhatsApp and encryption checks passed");
} finally {
  meta.close();
  await mongoose.disconnect();
  api.kill();
  await db.stop();
}

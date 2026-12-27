// Runs the API with a temporary database (data is lost on stop). Set ADMIN_PHONE to make that user a platform admin once registered.
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { spawn } from "node:child_process";
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = db.getUri("learnup");
if (!process.env.VAPID_PUBLIC_KEY) {
  const { default: webpush } = await import("web-push");
  const k = webpush.generateVAPIDKeys();
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: k.publicKey,
    VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: "mailto:dev@localhost.test",
  });
}
spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    MONGODB_URI: uri,
    JWT_SECRET: "local-only-secret-local-only-secret",
    WEB_ORIGIN: "http://localhost:5173",
    PORT: "4000",
  },
});
if (process.env.ADMIN_PHONE) {
  await mongoose.connect(uri);
  setInterval(
    () =>
      mongoose.connection
        .collection("users")
        .updateOne({ phone: process.env.ADMIN_PHONE }, { $set: { platformAdmin: true } }),
    3000,
  );
}

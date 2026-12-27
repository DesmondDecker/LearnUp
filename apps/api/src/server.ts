import path from "path";
import { limiter } from "./limits";
import { Lock } from "./models";
import express, { ErrorRequestHandler } from "express";
import mongoose from "mongoose";
import helmet from "helmet";
import compression from "compression";
import cors from "cors";
import cookieParser from "cookie-parser";
import { z, ZodError } from "zod";
import { authRouter } from "./auth";
import { schools } from "./schools";
import { admissions } from "./admissions";
import { academics } from "./academics";
import { transfers } from "./transfers";
import { fees } from "./fees";
import { shop } from "./shop";
import { community, remind } from "./community";
import { platform } from "./platform";
import { students } from "./students";
import { manage } from "./manage";
import { devices } from "./devices";
import { roster } from "./roster";
import { directory } from "./directory";
import { HttpError } from "./http";

const env = z
  .object({
    MONGODB_URI: z.string(),
    JWT_SECRET: z.string().min(32),
    WEB_ORIGIN: z.string().url(),
    PORT: z.coerce.number().default(4000),
  })
  .parse(process.env);
const app = express();
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));
app.get("/health", (_req, res) => void res.status(mongoose.connection.readyState === 1 ? 200 : 503).end());
app.use("/api", limiter("api", 60_000, 600));
app.use(compression());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { frameSrc: ["https://www.openstreetmap.org"], imgSrc: ["'self'", "data:", "blob:"] },
    },
  }),
  cors({ origin: [env.WEB_ORIGIN, "https://localhost", "capacitor://localhost"], credentials: true }),
  express.json({ limit: "100kb" }),
  cookieParser(),
);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/schools", schools);
app.use("/api/v1", directory);
app.use("/api/v1", roster);
app.use("/api/v1", devices);
app.use("/api/v1", manage);
app.use("/api/v1", students);
app.use("/api/v1", platform);
app.use("/api/v1", community);
app.use("/api/v1", shop);
app.use("/api/v1", fees);
app.use("/api/v1", transfers);
app.use("/api/v1", academics);
app.use("/api/v1", admissions);

const dist = process.env.WEB_DIST && path.resolve(process.env.WEB_DIST);
if (dist) {
  app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y" }));
  app.use(express.static(dist));
  app.use((req, res, next) =>
    req.method === "GET" && !req.path.startsWith("/api") ? res.sendFile(path.join(dist, "index.html")) : next(),
  );
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError)
    return void res.status(400).json({ error: "Invalid input", fields: err.flatten().fieldErrors });
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  if (err?.code === 11000) return void res.status(409).json({ error: "Already exists" });
  console.error(err);
  res.status(err?.status ?? 500).json({ error: "Request failed" });
};
app.use(onError);
export const ready = mongoose.connect(env.MONGODB_URI).then(async () => {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const run = () =>
    Lock.create({
      _id: `remind:${new Date().toISOString().slice(0, 13)}`,
      expiresAt: new Date(Date.now() + 2 * 3600_000),
    })
      .then(remind, () => {})
      .catch(console.error);
  run();
  setInterval(run, 3600_000).unref();
  return app.listen(env.PORT);
});

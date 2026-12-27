import { Router, Request, Response } from "express";
import { createHash, randomBytes, randomUUID } from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { limiter } from "./limits";
import { matchStep, newSecret } from "./totp";
import { seal, unseal } from "./files";
import { sendCode, useCode, whatsappOn } from "./whatsapp";
import { z } from "zod";
import { Device, Membership, Notification, ParentLink, PushSub, Session, User } from "./models";
import { HttpError, auth } from "./http";

const phone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^0/, "+232"))
  .pipe(z.string().regex(/^\+\d{8,15}$/, "Invalid phone number"));
const password = z.string().min(8).max(72);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const DAYS30 = 30 * 864e5;
const cookie = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/api/v1/auth",
};

// Browsers keep the refresh token in an httpOnly cookie. The native app sends X-Client: app and stores it securely.
const isApp = (req: Request) => req.get("x-client") === "app";
const presented = (req: Request) => hash(String((isApp(req) ? req.body?.refresh : req.cookies.refresh) ?? ""));

async function issue(res: Response, userId: string, family: string = randomUUID()) {
  const refresh = randomBytes(32).toString("hex");
  await Session.create({ userId, family, tokenHash: hash(refresh), expiresAt: new Date(Date.now() + DAYS30) });
  const accessToken = jwt.sign({}, process.env.JWT_SECRET!, { subject: userId, expiresIn: "15m" });
  if (isApp(res.req)) return { accessToken, refreshToken: refresh };
  res.cookie("refresh", refresh, { ...cookie, maxAge: DAYS30 });
  return { accessToken };
}

export const authRouter = Router();
const limit = limiter(
  "auth",
  15 * 60_000,
  20,
  (req) =>
    `${req.ip}:${String(req.body?.phone ?? "")
      .replace(/\D/g, "")
      .slice(-8)}`,
);

authRouter.post("/register", limit, async (req, res) => {
  const d = z
    .object({
      name: z.string().trim().min(2).max(100),
      phone,
      password,
      acceptTerms: z.literal(true, { message: "You must accept the terms and privacy notice" }),
    })
    .parse(req.body);
  if (whatsappOn() && !(await useCode(d.phone, req.body.code)))
    throw new HttpError(400, "Enter the code sent to your WhatsApp");
  const user = await User.create({
    name: d.name,
    phone: d.phone,
    passwordHash: await bcrypt.hash(d.password, 12),
    termsAcceptedAt: new Date(),
    termsVersion: "2026-12",
  });
  res.status(201).json(await issue(res, user.id));
});

authRouter.post("/login", limit, async (req, res) => {
  const d = z.object({ phone: z.string(), password }).parse(req.body);
  const who = /^\s*LU-/i.test(d.phone) ? { learnupId: d.phone.trim().toUpperCase() } : { phone: phone.parse(d.phone) };
  const user = await User.findOne(who).select("+passwordHash");
  if (!user || user.disabled || !(await bcrypt.compare(d.password, user.passwordHash)))
    throw new HttpError(401, "Wrong phone or password");
  if (user.totpOn) await secondStep(user.id, String(req.body.totp ?? ""));
  res.json(await issue(res, user.id));
});

authRouter.post("/refresh", async (req, res) => {
  const tokenHash = presented(req);
  const session = await Session.findOneAndUpdate(
    { tokenHash, used: false, expiresAt: { $gt: new Date() } },
    { used: true },
  );
  if (!session) {
    const old = await Session.findOne({ tokenHash });
    if (old) await Session.deleteMany({ family: old.family });
    throw new HttpError(401, "Session expired");
  }
  res.json(await issue(res, String(session.userId), session.family));
});

authRouter.post("/logout", async (req, res) => {
  const s = await Session.findOne({ tokenHash: presented(req) });
  if (s) {
    await Session.deleteMany({ family: s.family });
  }
  res.clearCookie("refresh", cookie).status(204).end();
});

authRouter.get("/me", auth, async (_req, res) => {
  res.json(await User.findById(res.locals.userId));
});

authRouter.post("/password", limit, auth, async (req, res) => {
  const d = z.object({ current: password, password }).parse(req.body);
  const user = (await User.findById(res.locals.userId).select("+passwordHash"))!;
  if (!(await bcrypt.compare(d.current, user.passwordHash))) throw new HttpError(400, "Current password is wrong");
  user.passwordHash = await bcrypt.hash(d.password, 12);
  await user.save();
  await Session.deleteMany({ userId: user._id });
  await Device.deleteMany({ userId: user._id });
  res.json(await issue(res, user.id));
});

authRouter.post("/reset", limit, async (req, res) => {
  const d = z.object({ phone, code: z.string().trim(), password }).parse(req.body);
  const user = await User.findOneAndUpdate(
    { phone: d.phone, resetHash: hash(d.code), resetExpires: { $gt: new Date() }, disabled: false },
    { passwordHash: await bcrypt.hash(d.password, 12), $unset: { resetHash: 1, resetExpires: 1 } },
  );
  if (!user) throw new HttpError(400, "That code is wrong or has expired");
  await Session.deleteMany({ userId: user._id });
  await Device.deleteMany({ userId: user._id });
  res.status(204).end();
});

// Removes the sign-in and personal profile. Records a school holds about a child stay with the school.
authRouter.post("/delete", limit, auth, async (req, res) => {
  const d = z.object({ password }).parse(req.body);
  const user = (await User.findById(res.locals.userId).select("+passwordHash"))!;
  if (!(await bcrypt.compare(d.password, user.passwordHash))) throw new HttpError(400, "Password is wrong");
  if (user.platformAdmin || user.studentId) throw new HttpError(403, "Ask LearnUp support to remove this account");
  for (const m of await Membership.find({ userId: user._id, role: "school_admin" }))
    if ((await Membership.countDocuments({ schoolId: m.schoolId, role: "school_admin" })) === 1)
      throw new HttpError(409, "Add another administrator to your school first");
  await Promise.all(
    [Session, PushSub, Membership, Notification, Device].map((M: any) => M.deleteMany({ userId: user._id })),
  );
  await ParentLink.deleteMany({ parentId: user._id });
  await User.updateOne({ _id: user._id }, { name: "Deleted user", disabled: true, $unset: { phone: 1 } });
  res.clearCookie("refresh", cookie).status(204).end();
});

// Each authenticator code works once.
async function secondStep(userId: string, code: string) {
  const u = (await User.findById(userId).select("+totp +totpStep"))!;
  const step = matchStep(unseal(Buffer.from(u.totp!, "base64")).toString(), code.trim());
  if (step === undefined || step <= (u.totpStep ?? 0))
    throw new HttpError(401, "Enter the code from your authenticator app");
  await User.updateOne({ _id: userId }, { totpStep: step });
}

authRouter.get("/config", (_req, res) => void res.json({ whatsapp: whatsappOn() }));
authRouter.post(
  "/code",
  limiter(
    "code",
    15 * 60_000,
    4,
    (req) =>
      `${req.ip}:${String(req.body?.phone ?? "")
        .replace(/\D/g, "")
        .slice(-8)}`,
  ),
  async (req, res) => {
    await sendCode(z.object({ phone }).parse(req.body).phone);
    res.status(204).end();
  },
);
authRouter.post("/reset-whatsapp", limit, async (req, res) => {
  const d = z.object({ phone, code: z.string().trim(), password }).parse(req.body);
  if (!(await useCode(d.phone, d.code))) throw new HttpError(400, "That code is wrong or has expired");
  const user = await User.findOneAndUpdate(
    { phone: d.phone, disabled: false },
    { passwordHash: await bcrypt.hash(d.password, 12) },
  );
  if (user) await Session.deleteMany({ userId: user._id });
  res.status(204).end();
});
authRouter.post("/mfa/setup", limit, auth, async (_req, res) => {
  const user = (await User.findById(res.locals.userId))!;
  if (user.totpOn) throw new HttpError(409, "Already turned on");
  const secret = newSecret();
  await User.updateOne({ _id: user._id }, { totp: seal(Buffer.from(secret)).toString("base64") });
  res.json({
    secret,
    uri: `otpauth://totp/LearnUp:${encodeURIComponent(user.phone ?? "account")}?secret=${secret}&issuer=LearnUp`,
  });
});
authRouter.post("/mfa/:action", limit, auth, async (req, res) => {
  const on = z.enum(["enable", "disable"]).parse(req.params.action) === "enable";
  await secondStep(res.locals.userId, z.object({ code: z.string() }).parse(req.body).code);
  await User.updateOne({ _id: res.locals.userId }, { totpOn: on });
  res.status(204).end();
});

export { phone };

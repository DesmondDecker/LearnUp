import { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { Membership, Role, User } from "./models";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const auth: RequestHandler = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    const { sub } = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ["HS256"] }) as { sub: string };
    const user = await User.findById(sub).select("disabled studentId");
    if (!user || user.disabled) throw new Error("disabled");
    if (user.studentId && !/^\/api\/v1\/(auth|student|notifications)(\/|\?|$)/.test(req.originalUrl))
      return next(new HttpError(403, "Not available to student accounts"));
    res.locals.userId = sub;
  } catch {
    return next(new HttpError(401, "Sign in required"));
  }
  next();
};

export const schoolRole =
  (...roles: Role[]): RequestHandler =>
  async (req, res, next) => {
    const schoolId = String(req.params.schoolId);
    if (!/^[a-f\d]{24}$/i.test(schoolId)) return next(new HttpError(403, "Forbidden"));
    const m = await Membership.findOne({ schoolId, userId: res.locals.userId, role: { $in: roles } });
    if (m?.role === "school_admin" && (await needsMfa(res.locals.userId)))
      return next(new HttpError(403, "Turn on two-step sign-in on your Account page"));
    next(m ? undefined : new HttpError(403, "Forbidden"));
  };

export const platformAdmin: RequestHandler = async (_req, res, next) => {
  const ok = await User.exists({ _id: res.locals.userId, platformAdmin: true });
  if (ok && (await needsMfa(res.locals.userId)))
    return next(new HttpError(403, "Turn on two-step sign-in on your Account page"));
  next(ok ? undefined : new HttpError(403, "Forbidden"));
};
// Set REQUIRE_ADMIN_MFA=1 to insist on two-step sign-in for administrators.
const needsMfa = async (userId: string) =>
  process.env.REQUIRE_ADMIN_MFA === "1" && !(await User.exists({ _id: userId, totpOn: true }));
export const skip = (req: { query: any }) =>
  (Math.min(Math.max(Math.trunc(Number(req.query.page)) || 1, 1), 1000) - 1) * 50;

import rateLimit, { Options } from "express-rate-limit";
import { Hit } from "./models";

// Counts live in the database so limits hold across several servers.
export const limiter = (name: string, windowMs: number, limit: number, keyGenerator?: Options["keyGenerator"]) =>
  rateLimit({
    windowMs,
    limit: limit * Number(process.env.RATE_LIMIT_FACTOR ?? 1),
    ...(keyGenerator && { keyGenerator }),
    store: {
      async increment(key: string) {
        const slot = Math.floor(Date.now() / windowMs),
          resetTime = new Date((slot + 1) * windowMs);
        const h = await Hit.findOneAndUpdate(
          { _id: `${name}:${key}:${slot}` },
          { $inc: { n: 1 }, $setOnInsert: { expiresAt: resetTime } },
          { upsert: true, returnDocument: "after" },
        );
        return { totalHits: h!.n!, resetTime };
      },
      async decrement() {},
      async resetKey() {},
    },
  });

// Per-IP request limits for the public API routes, so nobody can drain the
// CoinGecko, Solana RPC or Jupiter quota by calling them in a loop.
// A fixed one-minute window is counted in Upstash Redis, shared by every
// function instance. A local counter in front of it turns away floods without
// spending Redis commands. If Redis is not set up or not answering, requests
// are let through: a limiter outage must not take the app down.

import { pipeline, redisConfig } from "./redis.js";

const WINDOW_S = 60;

const local = new Map<string, { window: number; count: number }>();

function clientIp(request: Request): string {
  return request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown";
}

function tooMany(retryAfter: number): Response {
  return new Response(JSON.stringify({ error: "Too many requests. Wait a minute, then try again." }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter), "Cache-Control": "no-store" },
  });
}

/** Returns a 429 response when this IP is over `limit` requests per minute for `bucket`, otherwise null. */
export async function rateLimit(request: Request, env: Record<string, string | undefined>, bucket: string, limit: number): Promise<Response | null> {
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / WINDOW_S);
  const retryAfter = (window + 1) * WINDOW_S - now;
  const key = `rl:${bucket}:${clientIp(request)}:${window}`;

  const seen = local.get(key);
  const localCount = (seen?.window === window ? seen.count : 0) + 1;
  local.set(key, { window, count: localCount });
  if (local.size > 5000) for (const [k, v] of local) if (v.window !== window) local.delete(k);
  if (localCount > limit) return tooMany(retryAfter);

  try {
    const [count] = await pipeline(redisConfig(env), [["INCR", key], ["EXPIRE", key, WINDOW_S + 5]]);
    return Number(count) > limit ? tooMany(retryAfter) : null;
  } catch {
    return null;
  }
}

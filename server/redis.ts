// Minimal Upstash Redis REST client (fetch only, works in Node and edge runtimes).

export interface RedisConfig {
  url: string;
  token: string;
}

export function redisConfig(env: Record<string, string | undefined>): RedisConfig {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Alerts are not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
  return { url: url.replace(/\/$/, ""), token };
}

type Command = (string | number)[];

async function post(config: RedisConfig, path: string, body: unknown): Promise<unknown> {
  const response = await fetch(`${config.url}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null && "error" in payload ? String(payload.error) : `HTTP ${response.status}`;
    throw new Error(`Redis request failed: ${message}`);
  }
  return payload;
}

export async function redis(config: RedisConfig, ...command: Command): Promise<unknown> {
  const payload = await post(config, "", command) as { result?: unknown; error?: string };
  if (payload.error) throw new Error(`Redis error: ${payload.error}`);
  return payload.result;
}

/** Runs several commands in one HTTP round trip. Each command still counts toward Upstash usage. */
export async function pipeline(config: RedisConfig, commands: Command[]): Promise<unknown[]> {
  if (!commands.length) return [];
  const payload = await post(config, "/pipeline", commands) as { result?: unknown; error?: string }[];
  return payload.map((item) => {
    if (item.error) throw new Error(`Redis error: ${item.error}`);
    return item.result;
  });
}

export function parseJson<T>(value: unknown): T | null {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

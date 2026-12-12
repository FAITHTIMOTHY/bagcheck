import { redisConfig } from "../server/redis.js";
import { handleTelegramUpdate } from "../server/telegram.js";

export const config = { runtime: "edge" };

// Telegram webhook. Always answers 200 so Telegram doesn't retry a failing update forever.
export default async function handler(request: Request): Promise<Response> {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    await handleTelegramUpdate(await request.json(), process.env, redisConfig(process.env));
  } catch (reason) {
    console.error(reason instanceof Error ? reason.message : reason);
  }
  return new Response("ok");
}

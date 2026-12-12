// Local development worker: answers Telegram bot commands by long polling (no public
// webhook URL needed) and runs the alert check every minute. Production uses
// api/telegram.ts (webhook) and api/cron.ts (called by a scheduler) instead.
//
//   npm run worker

import { runAlertCheck } from "../server/alerts.js";
import { redisConfig } from "../server/redis.js";
import { handleTelegramUpdate, telegram } from "../server/telegram.js";

const env = process.env;
const token = env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set in .env.local.");
const cfg = redisConfig(env);
const CHECK_EVERY_MS = Number(env.ALERT_CHECK_INTERVAL_MS) || 60_000;

const time = () => new Date().toLocaleTimeString();

async function pollTelegram(): Promise<never> {
  let offset = 0;
  for (;;) {
    try {
      const updates = await telegram(token!, "getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }) as { update_id: number }[];
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update, env, cfg).catch((reason: unknown) =>
          console.error(`[${time()}] bot command failed:`, reason instanceof Error ? reason.message : reason));
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      console.error(`[${time()}] Telegram polling error: ${message}`);
      if (message.includes("webhook")) console.error("A webhook is set for this bot. Remove it with: npm run telegram:webhook -- --delete");
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
}

async function checkLoop(): Promise<never> {
  for (;;) {
    try {
      const summary = await runAlertCheck(env);
      console.log(`[${time()}] check: ${summary.subscribers} chats, ${summary.wallets} wallets, ${summary.tokens} tokens, ${summary.alertsSent} alerts sent (${summary.ms} ms)`);
      for (const error of summary.errors) console.warn(`   ! ${error}`);
    } catch (reason) {
      console.error(`[${time()}] check failed:`, reason instanceof Error ? reason.message : reason);
    }
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
  }
}

const me = await telegram(token, "getMe") as { username: string };
console.log(`BagCheck worker running as @${me.username}. Checking every ${CHECK_EVERY_MS / 1000}s. Ctrl+C to stop.`);
await Promise.all([pollTelegram(), checkLoop()]);

// Points the Telegram bot at the deployed webhook (api/telegram.ts), or removes it.
//
//   npm run telegram:webhook             -> uses APP_URL and TELEGRAM_WEBHOOK_SECRET
//   npm run telegram:webhook -- --delete -> back to long polling for `npm run worker`

import { telegram } from "../server/telegram.js";

const { TELEGRAM_BOT_TOKEN: token, APP_URL: appUrl, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set.");

if (process.argv.includes("--delete")) {
  await telegram(token, "deleteWebhook");
  console.log("Webhook removed. `npm run worker` can poll for updates now.");
} else {
  if (!appUrl?.startsWith("https://")) throw new Error("Set APP_URL to the deployed https:// URL first.");
  if (!secret) throw new Error("Set TELEGRAM_WEBHOOK_SECRET first.");
  const url = `${appUrl.replace(/\/$/, "")}/api/telegram`;
  await telegram(token, "setWebhook", { url, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
  console.log(`Webhook set to ${url}`);
  // The bot's Menu button. Linking a wallet has no entry: it only works through the app's one-time link.
  await telegram(token, "setMyCommands", {
    commands: [
      { command: "wallets", description: "See which wallets you're watching" },
      { command: "stop", description: "Turn off alerts and remove your wallets" },
      { command: "help", description: "How to link a wallet" },
    ],
  });
  console.log("Command menu set: /wallets, /stop, /help");
}

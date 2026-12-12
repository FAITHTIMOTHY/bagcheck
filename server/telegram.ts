// Telegram Bot API helpers and command handling (/start <code>, /wallets, /stop, /help).

import { parseJson, pipeline, redis, type RedisConfig } from "./redis.js";

export type Env = Record<string, string | undefined>;

export interface Subscription {
  wallets: string[];
  createdAt: number;
}

export const MAX_WALLETS_PER_CHAT = 5;
export const subKey = (chatId: string) => `sub:${chatId}`;
export const SUBS_SET = "subs";
export const linkKey = (code: string) => `link:${code}`;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const shortAddress = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

export async function telegram(token: string, method: string, body: Record<string, unknown> = {}): Promise<unknown> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as { ok?: boolean; result?: unknown; description?: string } | null;
  if (!payload?.ok) throw new Error(`Telegram ${method} failed: ${payload?.description ?? `HTTP ${response.status}`}`);
  return payload.result;
}

let cachedUsername = "";
export async function botUsername(token: string): Promise<string> {
  if (!cachedUsername) {
    const me = await telegram(token, "getMe") as { username?: string };
    if (!me.username) throw new Error("Telegram bot has no username.");
    cachedUsername = me.username;
  }
  return cachedUsername;
}

/** Telegram rejects localhost URLs in buttons, so buttons are only used for public https apps. */
export function canUseUrlButtons(appUrl: string): boolean {
  try {
    const url = new URL(appUrl);
    return url.protocol === "https:" && url.hostname !== "localhost" && !url.hostname.startsWith("127.");
  } catch {
    return false;
  }
}

export function appUrl(env: Env): string {
  return (env.APP_URL || "http://localhost:5199").replace(/\/$/, "");
}

export interface UrlButton {
  text: string;
  url: string;
}

/** Opens a page inside Phantom's in-app browser, where the wallet can sign. */
export function phantomBrowseLink(url: string, site: string): string {
  return `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(site)}`;
}

export function sendMessage(token: string, chatId: string, html: string, buttons: UrlButton[] = []) {
  return telegram(token, "sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(buttons.length ? { reply_markup: { inline_keyboard: [buttons] } } : {}),
  });
}

interface TelegramUpdate {
  message?: { chat?: { id?: number; type?: string }; text?: string };
}

export async function handleTelegramUpdate(update: unknown, env: Env, redisCfg: RedisConfig): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set.");
  const message = (update as TelegramUpdate).message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim() ?? "";
  if (chatId === undefined || !text.startsWith("/")) return;
  const chat = String(chatId);
  const [rawCommand, argument = ""] = text.split(/\s+/, 2);
  const command = rawCommand.split("@")[0].toLowerCase();
  const site = appUrl(env);

  if (command === "/start" && argument) {
    const wallet = await redis(redisCfg, "GETDEL", linkKey(argument));
    if (typeof wallet !== "string") {
      await sendMessage(token, chat, "This link has expired or was already used. Open BagCheck and tap <b>Get Telegram alerts</b> again.");
      return;
    }
    const existing = parseJson<Subscription>(await redis(redisCfg, "GET", subKey(chat)));
    const wallets = existing?.wallets ?? [];
    if (!wallets.includes(wallet)) {
      if (wallets.length >= MAX_WALLETS_PER_CHAT) {
        await sendMessage(token, chat, `You're already watching ${MAX_WALLETS_PER_CHAT} wallets. Send /stop to reset, then link again.`);
        return;
      }
      wallets.push(wallet);
    }
    const next: Subscription = { wallets, createdAt: existing?.createdAt ?? Date.now() };
    await pipeline(redisCfg, [["SET", subKey(chat), JSON.stringify(next)], ["SADD", SUBS_SET, chat]]);
    await sendMessage(token, chat, [
      `✅ <b>Watching wallet</b> <code>${escapeHtml(shortAddress(wallet))}</code>`,
      "",
      "BagCheck checks your tokens every minute with CoinGecko on-chain data and messages you when one turns high-risk: liquidity being pulled, a crash, a honeypot or freeze flag.",
      "",
      "You'll get a summary of anything already flagged within a minute.",
      "Send /wallets to see what's watched, or /stop to turn alerts off.",
    ].join("\n"));
    return;
  }

  if (command === "/wallets") {
    const sub = parseJson<Subscription>(await redis(redisCfg, "GET", subKey(chat)));
    await sendMessage(token, chat, sub?.wallets.length
      ? `<b>Watched wallets</b>\n${sub.wallets.map((wallet) => `• <code>${escapeHtml(wallet)}</code>`).join("\n")}`
      : "You're not watching any wallets yet.");
    return;
  }

  if (command === "/stop") {
    await pipeline(redisCfg, [["DEL", subKey(chat)], ["DEL", `alerted:${chat}`], ["SREM", SUBS_SET, chat]]);
    await sendMessage(token, chat, "🔕 Alerts are off and your watched wallets were removed. Link a wallet again from BagCheck any time.");
    return;
  }

  await sendMessage(token, chat, [
    "<b>BagCheck alerts</b>",
    "Get warned when a token you hold turns risky.",
    "",
    `1. Open BagCheck: ${escapeHtml(site)}`,
    "2. Sign in with your wallet",
    "3. Tap <b>Get Telegram alerts</b>",
    "",
    "Send /wallets to see what's watched, or /stop to turn alerts off.",
  ].join("\n"));
}

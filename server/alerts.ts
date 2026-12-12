import { coingeckoAddress, readWalletTokens, type TokenHolding } from "../shared/balances.js";
import { assessToken, liquidityDrainFlag, type LiquiditySample, type RiskFlag } from "../shared/risk.js";
import type { TokenMarket, TokenSecurity } from "../shared/types.js";
import { loadMarket, loadSecurity } from "./coingecko.js";
import { parseJson, pipeline, redis, redisConfig } from "./redis.js";
import { callSolanaRpc } from "./rpc.js";
import {
  appUrl,
  botUsername,
  canUseUrlButtons,
  escapeHtml,
  linkKey,
  phantomBrowseLink,
  sendMessage,
  subKey,
  SUBS_SET,
  type Env,
  type Subscription,
} from "./telegram.js";
import { verifyAlertLinkSignature } from "./verify.js";

const LINK_CODE_TTL_S = 15 * 60;
const SECURITY_CACHE_TTL_S = 60 * 60;
const ALERT_COOLDOWN_MS = 6 * 60 * 60_000;
const ALERTED_RETENTION_MS = 24 * 60 * 60_000;
const HISTORY_RETENTION_MS = 20 * 60_000;
const MIN_ALERT_VALUE_USD = 1;
const MAX_WALLETS_PER_RUN = 100;
const MAX_TOKENS_PER_WALLET = 500;
const MAX_SECURITY_LOOKUPS_PER_RUN = 40;
const MAX_ALERT_MESSAGES_PER_CHAT = 5;
const LIQUIDITY_HISTORY_KEY = "liqhist";
const securityKey = (address: string) => `sec:${address}`;
const alertedKey = (chatId: string) => `alerted:${chatId}`;

// ---------- linking ----------

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Verifies the wallet signature, then returns a one-time Telegram deep link that subscribes the chat. */
export async function createAlertLink(env: Env, wallet: string, message: string, signature: string): Promise<string> {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("Telegram alerts are not configured on the server.");
  verifyAlertLinkSignature(wallet, message, signature);
  const code = randomCode();
  await redis(redisConfig(env), "SET", linkKey(code), wallet, "EX", LINK_CODE_TTL_S);
  return `https://t.me/${await botUsername(token)}?start=${code}`;
}

export async function handleAlertsRequest(request: Request, env: Env): Promise<Response> {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return reply({ error: "Only POST requests are supported." }, 405);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (body?.action !== "link" || typeof body.wallet !== "string" || typeof body.message !== "string" || typeof body.signature !== "string") {
    return reply({ error: "Send { action: \"link\", wallet, message, signature }." }, 400);
  }
  try {
    return reply({ url: await createAlertLink(env, body.wallet, body.message, body.signature) });
  } catch (reason) {
    return reply({ error: reason instanceof Error ? reason.message : "Could not create the Telegram link." }, 400);
  }
}

// ---------- alert check ----------

interface PendingAlert {
  wallet: string;
  mint: string;
  symbol: string;
  valueUsd: number;
  flags: RiskFlag[];
}

export interface AlertRunSummary {
  subscribers: number;
  wallets: number;
  tokens: number;
  alertsSent: number;
  errors: string[];
  ms: number;
}

async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 100 ? 2 : 0 }).format(value);
const ATTRIBUTION = `<i>Data from <a href="https://www.coingecko.com/en/api">CoinGecko</a></i>`;
const short = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

function alertMessage(alert: PendingAlert, site: string): { html: string; link: string } {
  const link = `${site}/?wallet=${alert.wallet}&token=${encodeURIComponent(alert.mint)}`;
  const html = [
    `🚨 <b>${escapeHtml(alert.symbol)}</b> turned high-risk`,
    ...alert.flags.map((flag) => `• ${escapeHtml(flag.label)}`),
    "",
    `Your balance: <b>${money(alert.valueUsd)}</b> in wallet <code>${short(alert.wallet)}</code>`,
    "",
    ATTRIBUTION,
  ].join("\n");
  return { html, link };
}

function baselineMessage(alerts: PendingAlert[], site: string): string {
  const lines = alerts.slice(0, 10).map((alert) =>
    `• <b>${escapeHtml(alert.symbol)}</b> (${money(alert.valueUsd)}): ${escapeHtml(alert.flags[0].label)}`);
  if (alerts.length > 10) lines.push(`…and ${alerts.length - 10} more.`);
  return [
    `📋 <b>${alerts.length} token${alerts.length === 1 ? " is" : "s are"} already high-risk</b>`,
    ...lines,
    "",
    `From now on you'll only hear about new risks. Details: ${escapeHtml(site)}/?wallet=${alerts[0].wallet}`,
    "",
    ATTRIBUTION,
  ].join("\n");
}

export async function runAlertCheck(env: Env, now = Date.now()): Promise<AlertRunSummary> {
  const started = Date.now();
  const cfg = redisConfig(env);
  const token = env.TELEGRAM_BOT_TOKEN;
  const apiKey = env.COINGECKO_API_KEY;
  if (!token || !apiKey) throw new Error("TELEGRAM_BOT_TOKEN and COINGECKO_API_KEY must be set.");
  const errors: string[] = [];

  // 1. Subscribers and what they were already alerted about.
  const chatIds = (await redis(cfg, "SMEMBERS", SUBS_SET) as string[] | null) ?? [];
  if (!chatIds.length) return { subscribers: 0, wallets: 0, tokens: 0, alertsSent: 0, errors, ms: Date.now() - started };
  const stored = await redis(cfg, "MGET", ...chatIds.map(subKey), ...chatIds.map(alertedKey)) as (string | null)[];
  const subs = new Map<string, Subscription>();
  const alerted = new Map<string, Record<string, number> | null>();
  chatIds.forEach((chatId, index) => {
    const sub = parseJson<Subscription>(stored[index]);
    if (sub?.wallets.length) subs.set(chatId, sub);
    alerted.set(chatId, parseJson<Record<string, number>>(stored[chatIds.length + index]));
  });

  // 2. Balances for every watched wallet (deduplicated).
  const wallets = [...new Set([...subs.values()].flatMap((sub) => sub.wallets))].slice(0, MAX_WALLETS_PER_RUN);
  const rpc = (method: string, params: unknown[]) => callSolanaRpc(method, params, env.SOLANA_RPC_URL);
  const balances = new Map<string, TokenHolding[]>();
  await mapLimit(wallets, 5, async (wallet) => {
    try {
      balances.set(wallet, await readWalletTokens(rpc, wallet));
    } catch (reason) {
      errors.push(`${short(wallet)}: ${reason instanceof Error ? reason.message : "balance read failed"}`);
    }
  });

  // 3. Market data for every held token. Cost scales with distinct tokens, not users.
  const addresses = [...new Set([...balances.values()].flatMap((holdings) => holdings.slice(0, MAX_TOKENS_PER_WALLET)).map((holding) => coingeckoAddress(holding.mint)))];
  const market: Record<string, TokenMarket> = {};
  for (let i = 0; i < addresses.length; i += 100) {
    try {
      Object.assign(market, (await loadMarket(addresses.slice(i, i + 100), apiKey)).tokens);
    } catch (reason) {
      errors.push(reason instanceof Error ? reason.message : "CoinGecko market request failed.");
    }
  }

  const valueOf = (holding: TokenHolding) => {
    const price = market[coingeckoAddress(holding.mint)]?.priceUsd;
    return price == null ? null : Number(holding.amount) * price;
  };
  const exposure = new Map<string, number>();
  for (const holdings of balances.values()) {
    for (const holding of holdings) {
      const value = valueOf(holding);
      if (value !== null && value >= MIN_ALERT_VALUE_USD) {
        const address = coingeckoAddress(holding.mint);
        exposure.set(address, (exposure.get(address) ?? 0) + value);
      }
    }
  }
  const relevant = [...exposure.keys()];

  // 4. Security data (cached in Redis for an hour) and liquidity history, in one round trip.
  const [securityRaw, historyRaw] = relevant.length
    ? await pipeline(cfg, [["MGET", ...relevant.map(securityKey)], ["HMGET", LIQUIDITY_HISTORY_KEY, ...relevant]]) as [(string | null)[], (string | null)[]]
    : [[], []];
  const security: Record<string, TokenSecurity> = {};
  const misses: string[] = [];
  relevant.forEach((address, index) => {
    const cached = parseJson<TokenSecurity>(securityRaw[index]);
    if (cached) security[address] = cached;
    else misses.push(address);
  });
  const toFetch = misses.sort((a, b) => (exposure.get(b) ?? 0) - (exposure.get(a) ?? 0)).slice(0, MAX_SECURITY_LOOKUPS_PER_RUN);
  const writes: (string | number)[][] = [];
  if (toFetch.length) {
    try {
      const fetched = await loadSecurity(toFetch, apiKey);
      for (const [address, value] of Object.entries(fetched.security)) {
        security[address] = value;
        writes.push(["SET", securityKey(address), JSON.stringify(value), "EX", SECURITY_CACHE_TTL_S]);
      }
    } catch (reason) {
      errors.push(reason instanceof Error ? reason.message : "CoinGecko security request failed.");
    }
  }

  const drainFlags = new Map<string, RiskFlag>();
  const historyUpdates: string[] = [];
  relevant.forEach((address, index) => {
    const history = (parseJson<LiquiditySample[]>(historyRaw[index]) ?? []).filter((sample) => now - sample.t <= HISTORY_RETENTION_MS);
    const current = market[address]?.liquidityUsd ?? null;
    const flag = liquidityDrainFlag(history, current, now);
    if (flag) drainFlags.set(address, flag);
    if (current !== null) historyUpdates.push(address, JSON.stringify([...history, { t: now, usd: current }]));
  });
  if (historyUpdates.length) writes.push(["HSET", LIQUIDITY_HISTORY_KEY, ...historyUpdates]);

  // 5. Decide what is new for each chat.
  const site = appUrl(env);
  const buttons = canUseUrlButtons(site);
  let alertsSent = 0;
  for (const [chatId, sub] of subs) {
    const previous = alerted.get(chatId);
    const isBaseline = previous === null || previous === undefined;
    const seen: Record<string, number> = {};
    for (const [key, at] of Object.entries(previous ?? {})) if (now - at < ALERTED_RETENTION_MS) seen[key] = at;

    const pending: PendingAlert[] = [];
    for (const wallet of sub.wallets) {
      for (const holding of balances.get(wallet) ?? []) {
        const valueUsd = valueOf(holding);
        if (valueUsd === null || valueUsd < MIN_ALERT_VALUE_USD) continue;
        const address = coingeckoAddress(holding.mint);
        const drain = drainFlags.get(address);
        const risk = assessToken(valueUsd, market[address], security[address], drain ? [drain] : []);
        const fresh = risk.flags.filter((flag) => {
          if (flag.severity !== "high") return false;
          const key = `${wallet}:${holding.mint}:${flag.id}`;
          const last = seen[key];
          return last === undefined || now - last >= ALERT_COOLDOWN_MS;
        });
        if (!fresh.length) continue;
        for (const flag of fresh) seen[`${wallet}:${holding.mint}:${flag.id}`] = now;
        pending.push({ wallet, mint: holding.mint, symbol: market[address]?.symbol || holding.symbol || short(holding.mint), valueUsd, flags: fresh });
      }
    }

    try {
      if (pending.length && isBaseline) {
        await sendMessage(token, chatId, baselineMessage(pending.sort((a, b) => b.valueUsd - a.valueUsd), site));
        alertsSent++;
      } else {
        for (const alert of pending.sort((a, b) => b.valueUsd - a.valueUsd).slice(0, MAX_ALERT_MESSAGES_PER_CHAT)) {
          const { html, link } = alertMessage(alert, site);
          await sendMessage(token, chatId, buttons ? html : `${html}\n\nOpen: ${escapeHtml(link)}`,
            buttons ? [{ text: "Open in BagCheck", url: link }, { text: "Sell in Phantom", url: phantomBrowseLink(link, site) }] : []);
          alertsSent++;
        }
      }
    } catch (reason) {
      errors.push(`chat ${chatId}: ${reason instanceof Error ? reason.message : "send failed"}`);
      if (/blocked|chat not found|deactivated/i.test(String(reason))) {
        writes.push(["SREM", SUBS_SET, chatId], ["DEL", subKey(chatId), alertedKey(chatId)]);
        continue;
      }
    }
    writes.push(["SET", alertedKey(chatId), JSON.stringify(seen)]);
  }

  await pipeline(cfg, writes);
  return { subscribers: subs.size, wallets: wallets.length, tokens: relevant.length, alertsSent, errors, ms: Date.now() - started };
}

export async function handleCronRequest(request: Request, env: Env): Promise<Response> {
  const secret = env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? new URL(request.url).searchParams.get("key");
  if (!secret || supplied !== secret) return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    return Response.json(await runAlertCheck(env), { headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    return Response.json({ error: reason instanceof Error ? reason.message : "Alert check failed." }, { status: 500 });
  }
}

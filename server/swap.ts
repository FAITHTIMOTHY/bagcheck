// Sell-to-USDC through Jupiter's Ultra API. Jupiter finds the route, builds the
// transaction, and lands it after the user's wallet signs. BagCheck never holds keys.

import { USDC_MINT } from "../shared/balances.js";

const ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const LITE_ROOT = "https://lite-api.jup.ag/ultra/v1";
const KEYED_ROOT = "https://api.jup.ag/ultra/v1";

export interface SellQuote {
  requestId: string;
  transaction: string;
  inAmount: string;
  outAmount: string;
  minOutAmount: string;
  slippageBps: number;
  priceImpactPercent: number | null;
  inUsdValue: number | null;
  outUsdValue: number | null;
  route: string[];
  feeBps: number | null;
}

export interface SellResult {
  signature: string;
  outAmount: string | null;
}

type Env = Record<string, string | undefined>;

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const num = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

async function jupiter(env: Env, path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const key = env.JUPITER_API_KEY;
  let response: Response;
  try {
    response = await fetch(`${key ? KEYED_ROOT : LITE_ROOT}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(key ? { "x-api-key": key } : {}), ...init?.headers },
    });
  } catch {
    throw new Error("Could not reach Jupiter. Check your connection and retry.");
  }
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!payload) throw new Error(`Jupiter returned HTTP ${response.status}.`);
  if (response.status === 429) throw new Error("Jupiter is rate-limiting requests. Wait a few seconds and retry.");
  return payload;
}

export async function getSellQuote(env: Env, inputMint: string, amount: string, taker: string): Promise<SellQuote> {
  const query = new URLSearchParams({ inputMint, outputMint: USDC_MINT, amount, taker });
  const order = await jupiter(env, `/order?${query}`);
  const transaction = typeof order.transaction === "string" ? order.transaction : "";
  if (!transaction || typeof order.requestId !== "string") {
    const reason = typeof order.errorMessage === "string" ? order.errorMessage : typeof order.error === "string" ? order.error : "";
    throw new Error(reason === "Insufficient funds"
      ? "Not enough balance for this sale (keep a little SOL for network fees)."
      : reason ? `Jupiter can't sell this token right now: ${reason}` : "Jupiter found no route to sell this token. It may have no liquidity.");
  }
  const routePlan = Array.isArray(order.routePlan) ? order.routePlan as Record<string, unknown>[] : [];
  return {
    requestId: order.requestId,
    transaction,
    inAmount: String(order.inAmount ?? amount),
    outAmount: String(order.outAmount ?? "0"),
    minOutAmount: String(order.otherAmountThreshold ?? order.outAmount ?? "0"),
    slippageBps: num(order.slippageBps) ?? 0,
    priceImpactPercent: num(order.priceImpact) ?? (num(order.priceImpactPct) === null ? null : num(order.priceImpactPct)! * 100),
    inUsdValue: num(order.inUsdValue),
    outUsdValue: num(order.outUsdValue),
    route: [...new Set(routePlan.map((step) => {
      const info = step.swapInfo as Record<string, unknown> | undefined;
      return typeof info?.label === "string" ? info.label : "";
    }).filter(Boolean))],
    feeBps: num(order.feeBps),
  };
}

export async function executeSell(env: Env, signedTransaction: string, requestId: string): Promise<SellResult> {
  const result = await jupiter(env, "/execute", { method: "POST", body: JSON.stringify({ signedTransaction, requestId }) });
  if (result.status !== "Success" || typeof result.signature !== "string") {
    const reason = typeof result.error === "string" ? result.error : "The swap did not complete.";
    throw new Error(/slippage|0x1771/i.test(reason)
      ? "The price moved before your swap landed, so it was cancelled. Nothing was sold. Get a fresh quote and retry."
      : `Swap failed: ${reason}`);
  }
  return { signature: result.signature, outAmount: typeof result.outputAmountResult === "string" ? result.outputAmountResult : null };
}

export async function handleSwapRequest(request: Request, env: Env): Promise<Response> {
  try {
    if (request.method === "GET") {
      const url = new URL(request.url);
      const inputMint = url.searchParams.get("inputMint") ?? "";
      const amount = url.searchParams.get("amount") ?? "";
      const taker = url.searchParams.get("taker") ?? "";
      if (!ADDRESS_PATTERN.test(inputMint) || !ADDRESS_PATTERN.test(taker) || !/^[1-9]\d{0,30}$/.test(amount)) {
        return reply({ error: "Provide a valid inputMint, a positive integer amount, and the taker wallet." }, 400);
      }
      if (inputMint === USDC_MINT) return reply({ error: "This token is already USDC." }, 400);
      return reply(await getSellQuote(env, inputMint, amount, taker));
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => null) as Record<string, unknown> | null;
      if (typeof body?.signedTransaction !== "string" || typeof body.requestId !== "string") {
        return reply({ error: "Send { signedTransaction, requestId }." }, 400);
      }
      return reply(await executeSell(env, body.signedTransaction, body.requestId));
    }
    return reply({ error: "Use GET for a quote or POST to execute." }, 405);
  } catch (reason) {
    return reply({ error: reason instanceof Error ? reason.message : "Swap request failed." }, 502);
  }
}

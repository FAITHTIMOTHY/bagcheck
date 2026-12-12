import { readWalletTokens, type TokenHolding } from "../shared/balances";

export type { TokenHolding };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch("/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, params }),
      signal: controller.signal,
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!isRecord(payload)) throw new Error(`Solana RPC returned ${response.status}.`);
    if (typeof payload.error === "string") throw new Error(payload.error);
    return payload.result;
  } catch (reason) {
    if (reason instanceof DOMException && reason.name === "AbortError") {
      throw new Error("Solana RPC request timed out. Check your connection and retry.");
    }
    throw reason;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function fetchWalletTokens(owner: string): Promise<TokenHolding[]> {
  return readWalletTokens(rpc, owner);
}

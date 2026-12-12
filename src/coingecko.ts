import type {
  AssetResponse,
  MarketResponse,
  SecurityResponse,
  TokenMarket,
  TokenSecurity,
} from "../shared/types";
import { coingeckoAddress, NATIVE_SOL_MINT } from "../shared/balances";

export { coingeckoAddress, NATIVE_SOL_MINT };

const MARKET_BATCH = 100;
const SECURITY_BATCH = 40;
const PARALLEL_BATCHES = 3;
async function callApi<T>(params: Record<string, string>): Promise<T> {
  const url = new URL("/api/coingecko", window.location.origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : `CoinGecko request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

function remap<T>(mints: string[], byAddress: Record<string, T>): Record<string, T> {
  const result: Record<string, T> = {};
  for (const mint of mints) {
    const value = byAddress[coingeckoAddress(mint)];
    if (value) result[mint] = value;
  }
  return result;
}

export async function fetchMarket(mints: string[]): Promise<{ tokens: Record<string, TokenMarket>; errors: string[] }> {
  const addresses = [...new Set(mints.map(coingeckoAddress))];
  const tokens: Record<string, TokenMarket> = {};
  const errors: string[] = [];
  const batches: string[][] = [];
  for (let i = 0; i < addresses.length; i += MARKET_BATCH) batches.push(addresses.slice(i, i + MARKET_BATCH));
  // A few batches in parallel: fast for big wallets without bursting the API.
  for (let i = 0; i < batches.length; i += PARALLEL_BATCHES) {
    const results = await Promise.all(batches.slice(i, i + PARALLEL_BATCHES).map((batch) =>
      callApi<MarketResponse>({ action: "market", addresses: batch.join(",") })));
    for (const result of results) {
      Object.assign(tokens, result.tokens);
      errors.push(...result.errors);
    }
  }
  return { tokens: remap(mints, tokens), errors };
}

export async function fetchSecurity(mints: string[]): Promise<Record<string, TokenSecurity>> {
  const addresses = [...new Set(mints.map(coingeckoAddress))].slice(0, SECURITY_BATCH);
  if (!addresses.length) return {};
  const result = await callApi<SecurityResponse>({ action: "security", addresses: addresses.join(",") });
  return remap(mints, result.security);
}

export function fetchAsset(mint: string): Promise<AssetResponse> {
  return callApi<AssetResponse>({ action: "asset", address: coingeckoAddress(mint) });
}

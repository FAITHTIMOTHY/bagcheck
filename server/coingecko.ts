import type {
  AssetResponse,
  MarketResponse,
  PoolSummary,
  SecurityResponse,
  TokenMarket,
  TokenSecurity,
} from "../shared/types.js";

const API_ROOT = "https://pro-api.coingecko.com/api/v3";
const ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_MARKET_ADDRESSES = 100;
const MAX_SECURITY_ADDRESSES = 40;
const MULTI_CHUNK = 30;
const SECURITY_CONCURRENCY = 8;

const TTL = { market: 30_000, security: 10 * 60_000, pools: 2 * 60_000 } as const;

class CoinGeckoError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// In-memory cache with in-flight de-duplication. Lives as long as the server instance;
// cuts repeat calls from polling clients and the alert worker.
const cache = new Map<string, { expires: number; value: Promise<unknown> }>();

function cachedRequest(path: string, apiKey: string, ttl: number): Promise<unknown> {
  const now = Date.now();
  const hit = cache.get(path);
  if (hit && hit.expires > now) return hit.value;
  const value = requestCoinGecko(path, apiKey);
  cache.set(path, { expires: now + ttl, value });
  value.catch(() => cache.delete(path));
  if (cache.size > 2_000) {
    for (const [key, entry] of cache) if (entry.expires <= now) cache.delete(key);
  }
  return value;
}

async function requestCoinGecko(path: string, apiKey: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_ROOT}${path}`, { headers: { "x-cg-pro-api-key": apiKey } });
  } catch {
    throw new CoinGeckoError("Could not reach CoinGecko. Check the server connection and retry.", 502);
  }
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403
      ? "CoinGecko rejected the server API key. Check COINGECKO_API_KEY."
      : response.status === 429
        ? "CoinGecko rate limit reached. Wait briefly, then retry."
        : `CoinGecko returned HTTP ${response.status}.`;
    throw new CoinGeckoError(message, response.status);
  }
  try {
    return await response.json() as unknown;
  } catch {
    throw new CoinGeckoError("CoinGecko returned invalid JSON.", 502);
  }
}

// ---------- parsing helpers ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function at(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function num(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** CoinGecko reports security fields as "yes" / "no" / "unknown". */
function yesNo(value: unknown): boolean | null {
  if (value === true || value === "yes") return true;
  if (value === false || value === "no") return false;
  return null;
}

function lookup(record: unknown, address: string): unknown {
  if (!isRecord(record)) return undefined;
  if (address in record) return record[address];
  const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === address.toLowerCase());
  return key ? record[key] : undefined;
}

function parseSecurity(payload: unknown): TokenSecurity {
  const info = at(payload, "data", "attributes");
  return {
    gtScore: num(at(info, "gt_score")),
    gtVerified: typeof at(info, "gt_verified") === "boolean" ? at(info, "gt_verified") as boolean : null,
    holderCount: num(at(info, "holders", "count")),
    top10HoldersPercent: num(at(info, "holders", "distribution_percentage", "top_10")),
    mintAuthority: yesNo(at(info, "mint_authority")),
    freezeAuthority: yesNo(at(info, "freeze_authority")),
    honeypot: yesNo(at(info, "is_honeypot")),
    developerHoldingPercent: num(at(info, "developer_holding_percentage")),
  };
}

// ---------- data loaders (also usable directly by the alert worker) ----------

export async function loadMarket(addresses: string[], apiKey: string): Promise<MarketResponse> {
  const tokens: Record<string, TokenMarket> = {};
  const errors: string[] = [];

  const multiChunks: string[][] = [];
  for (let i = 0; i < addresses.length; i += MULTI_CHUNK) multiChunks.push(addresses.slice(i, i + MULTI_CHUNK));

  const changeQuery = "include_24hr_price_change=true";
  const [multiResults, simpleResult] = await Promise.all([
    Promise.allSettled(multiChunks.map((chunk) =>
      cachedRequest(`/onchain/networks/solana/tokens/multi/${chunk.join(",")}`, apiKey, TTL.market))),
    cachedRequest(`/onchain/simple/networks/solana/token_price/${addresses.join(",")}?${changeQuery}`, apiKey, TTL.market)
      .then((value) => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason })),
  ]);

  for (const result of multiResults) {
    if (result.status === "rejected") {
      errors.push(result.reason instanceof Error ? result.reason.message : "A CoinGecko market request failed.");
      continue;
    }
    const list = at(result.value, "data");
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const a = at(item, "attributes");
      const address = str(at(a, "address"));
      if (!address) continue;
      tokens[address] = {
        address,
        name: str(at(a, "name")),
        symbol: str(at(a, "symbol")),
        imageUrl: str(at(a, "image_url")).startsWith("http") ? str(at(a, "image_url")) : "",
        coingeckoId: str(at(a, "coingecko_coin_id")),
        priceUsd: num(at(a, "price_usd")),
        priceChange24h: null,
        volume24hUsd: num(at(a, "volume_usd", "h24")),
        liquidityUsd: num(at(a, "total_reserve_in_usd")),
        marketCapUsd: num(at(a, "market_cap_usd")),
        fdvUsd: num(at(a, "fdv_usd")),
      };
    }
  }

  if (simpleResult.ok) {
    const changes = at(simpleResult.value, "data", "attributes", "h24_price_change_percentage");
    for (const address of Object.keys(tokens)) tokens[address].priceChange24h = num(lookup(changes, address));
  } else {
    errors.push("24h price change is temporarily unavailable.");
  }

  if (!Object.keys(tokens).length && errors.length) throw new CoinGeckoError(errors[0], 502);
  return { tokens, errors };
}

export async function loadSecurity(addresses: string[], apiKey: string): Promise<SecurityResponse> {
  const security: Record<string, TokenSecurity> = {};
  const errors = new Set<string>();
  const queue = [...addresses];

  const worker = async () => {
    for (let address = queue.shift(); address; address = queue.shift()) {
      try {
        const payload = await cachedRequest(`/onchain/networks/solana/tokens/${address}/info`, apiKey, TTL.security);
        security[address] = parseSecurity(payload);
      } catch (reason) {
        errors.add(reason instanceof Error ? reason.message : "A CoinGecko token-info request failed.");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SECURITY_CONCURRENCY, addresses.length) }, worker));
  return { security, errors: [...errors] };
}

export async function loadAsset(address: string, apiKey: string): Promise<AssetResponse> {
  const [infoResult, poolsResult] = await Promise.allSettled([
    cachedRequest(`/onchain/networks/solana/tokens/${address}/info`, apiKey, TTL.security),
    cachedRequest(`/onchain/networks/solana/tokens/${address}/pools?sort=h24_volume_usd_liquidity_desc&include=dex`, apiKey, TTL.pools),
  ]);
  const errors: string[] = [];
  const security = infoResult.status === "fulfilled" ? parseSecurity(infoResult.value) : null;
  if (infoResult.status === "rejected") errors.push("Token security info is unavailable.");

  let pools: PoolSummary[] = [];
  if (poolsResult.status === "fulfilled") {
    const included = at(poolsResult.value, "included");
    const dexNames = new Map<string, string>();
    if (Array.isArray(included)) {
      for (const item of included) dexNames.set(str(at(item, "id")), str(at(item, "attributes", "name")));
    }
    const list = at(poolsResult.value, "data");
    pools = (Array.isArray(list) ? list : [])
      .map((item): PoolSummary => ({
        name: str(at(item, "attributes", "name")),
        address: str(at(item, "attributes", "address")),
        dex: dexNames.get(str(at(item, "relationships", "dex", "data", "id"))) ?? "",
        liquidityUsd: num(at(item, "attributes", "reserve_in_usd")),
        volume24hUsd: num(at(item, "attributes", "volume_usd", "h24")),
        priceChange24h: num(at(item, "attributes", "price_change_percentage", "h24")),
        createdAt: str(at(item, "attributes", "pool_created_at")),
      }))
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
      .slice(0, 3);
  } else {
    errors.push("Pool data is unavailable.");
  }

  if (!security && !pools.length) {
    const reason = infoResult.status === "rejected" ? infoResult.reason : null;
    throw reason instanceof CoinGeckoError ? reason : new CoinGeckoError("CoinGecko could not load this token.", 502);
  }
  return { security, pools, errors };
}

// ---------- HTTP handler ----------

function json(body: unknown, status = 200, maxAge = 0): Response {
  const cacheControl = status === 200 && maxAge > 0
    ? `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 2}`
    : "no-store";
  return Response.json(body, { status, headers: { "Cache-Control": cacheControl } });
}

function addressList(url: URL, max: number): string[] | null {
  const addresses = [...new Set((url.searchParams.get("addresses") ?? "").split(",").filter(Boolean))];
  if (!addresses.length || addresses.length > max || addresses.some((address) => !ADDRESS_PATTERN.test(address))) return null;
  return addresses;
}

export async function handleCoinGeckoRequest(request: Request, apiKey?: string): Promise<Response> {
  if (request.method !== "GET") return json({ error: "Only GET requests are supported." }, 405);
  if (!apiKey) return json({ error: "CoinGecko is not configured. Set COINGECKO_API_KEY on the server." }, 503);

  const url = new URL(request.url);
  const action = url.searchParams.get("action");

  try {
    if (action === "market") {
      const addresses = addressList(url, MAX_MARKET_ADDRESSES);
      if (!addresses) return json({ error: `Provide 1 to ${MAX_MARKET_ADDRESSES} valid Solana token mint addresses.` }, 400);
      return json(await loadMarket(addresses, apiKey), 200, 30);
    }
    if (action === "security") {
      const addresses = addressList(url, MAX_SECURITY_ADDRESSES);
      if (!addresses) return json({ error: `Provide 1 to ${MAX_SECURITY_ADDRESSES} valid Solana token mint addresses.` }, 400);
      return json(await loadSecurity(addresses, apiKey), 200, 600);
    }
    if (action === "asset") {
      const address = url.searchParams.get("address") ?? "";
      if (!ADDRESS_PATTERN.test(address)) return json({ error: "Provide a valid Solana token mint address." }, 400);
      return json(await loadAsset(address, apiKey), 200, 120);
    }
    return json({ error: "Choose action=market, security, or asset." }, 400);
  } catch (reason) {
    if (reason instanceof CoinGeckoError) return json({ error: reason.message }, reason.status);
    return json({ error: reason instanceof Error ? reason.message : "CoinGecko request failed." }, 502);
  }
}

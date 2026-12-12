// Shapes returned by our /api/coingecko proxy. The server normalizes CoinGecko's
// JSON into these, so the browser (and the alert worker) never parse raw responses.

export interface TokenMarket {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string;
  coingeckoId: string;
  priceUsd: number | null;
  priceChange24h: number | null;
  volume24hUsd: number | null;
  /** Total reserves across all of the token's pools, in USD. */
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
}

export interface TokenSecurity {
  gtScore: number | null;
  gtVerified: boolean | null;
  holderCount: number | null;
  top10HoldersPercent: number | null;
  /** true = an address can still mint new supply. */
  mintAuthority: boolean | null;
  /** true = an address can freeze holders' token accounts. */
  freezeAuthority: boolean | null;
  honeypot: boolean | null;
  developerHoldingPercent: number | null;
}

export interface PoolSummary {
  name: string;
  address: string;
  dex: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceChange24h: number | null;
  createdAt: string;
}

export interface MarketResponse {
  tokens: Record<string, TokenMarket>;
  errors: string[];
}

export interface SecurityResponse {
  security: Record<string, TokenSecurity>;
  errors: string[];
}

export interface AssetResponse {
  security: TokenSecurity | null;
  pools: PoolSummary[];
  errors: string[];
}

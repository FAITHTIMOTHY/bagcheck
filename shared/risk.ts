import type { TokenMarket, TokenSecurity } from "./types.js";

// Transparent, rule-based risk checks. Every flag says what was measured, so a user
// (or a judge) can see exactly why a token was marked. Shared by the UI and the alert worker.

export type Severity = "high" | "medium" | "info";
export type RiskLevel = "high" | "medium" | "ok" | "unknown";

export interface RiskFlag {
  id: string;
  severity: Severity;
  label: string;
}

export interface RiskAssessment {
  level: RiskLevel;
  flags: RiskFlag[];
}

export const RISK_THRESHOLDS = {
  thinLiquidityUsd: 10_000,
  lowLiquidityUsd: 100_000,
  exitImpactHigh: 0.1,
  exitImpactMedium: 0.02,
  crashPercent: -30,
  dropPercent: -15,
  deadVolumeUsd: 1_000,
  concentratedTop10Percent: 70,
  lowGtScore: 30,
  developerHoldingPercent: 20,
} as const;

const compactUsd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value);

export interface LiquiditySample {
  /** Unix ms */
  t: number;
  usd: number;
}

export const DRAIN_RULE = {
  windowMs: 15 * 60_000,
  dropFraction: 0.3,
  minPeakUsd: 5_000,
} as const;

/** Early rug warning: pool liquidity fell sharply within the recent window. */
export function liquidityDrainFlag(history: LiquiditySample[], currentUsd: number | null, now = Date.now()): RiskFlag | null {
  if (currentUsd === null) return null;
  const recent = history.filter((sample) => now - sample.t <= DRAIN_RULE.windowMs);
  if (!recent.length) return null;
  const peak = recent.reduce((best, sample) => (sample.usd > best.usd ? sample : best));
  if (peak.usd < DRAIN_RULE.minPeakUsd) return null;
  const drop = (peak.usd - currentUsd) / peak.usd;
  if (drop < DRAIN_RULE.dropFraction) return null;
  const minutes = Math.max(1, Math.round((now - peak.t) / 60_000));
  return {
    id: "liquidity-drain",
    severity: "high",
    label: `Liquidity fell ${(drop * 100).toFixed(0)}% in ${minutes} min (${compactUsd(peak.usd)} → ${compactUsd(currentUsd)})`,
  };
}

export function assessToken(
  valueUsd: number | null,
  market: TokenMarket | undefined,
  security: TokenSecurity | undefined,
  extraFlags: RiskFlag[] = [],
): RiskAssessment {
  const flags: RiskFlag[] = [...extraFlags];
  const t = RISK_THRESHOLDS;

  if (!market || market.priceUsd === null) {
    return {
      level: "unknown",
      flags: [{ id: "untracked", severity: "info", label: "No CoinGecko market data: no tracked pool or price" }],
    };
  }

  const verified = security?.gtVerified === true;

  if (security?.honeypot === true) {
    flags.push({ id: "honeypot", severity: "high", label: "Flagged as a honeypot: you may not be able to sell" });
  }

  const liquidity = market.liquidityUsd;
  if (liquidity !== null) {
    if (liquidity < t.thinLiquidityUsd) {
      flags.push({ id: "liquidity", severity: "high", label: `Very thin liquidity: ${compactUsd(liquidity)} across all pools` });
    } else if (liquidity < t.lowLiquidityUsd) {
      flags.push({ id: "liquidity", severity: "medium", label: `Low liquidity: ${compactUsd(liquidity)} across all pools` });
    }

    if (valueUsd !== null && liquidity > 0) {
      const share = valueUsd / liquidity;
      if (share >= t.exitImpactMedium) {
        flags.push({
          id: "exit-impact",
          severity: share >= t.exitImpactHigh ? "high" : "medium",
          label: `Your balance is ${(share * 100).toFixed(1)}% of pool liquidity: selling it will move the price`,
        });
      }
    }
  }

  const change = market.priceChange24h;
  if (change !== null && change <= t.dropPercent) {
    flags.push({
      id: "price-drop",
      severity: change <= t.crashPercent ? "high" : "medium",
      label: `Down ${Math.abs(change).toFixed(1)}% in 24h`,
    });
  }

  if (market.volume24hUsd !== null && market.volume24hUsd < t.deadVolumeUsd) {
    flags.push({ id: "volume", severity: "medium", label: `Barely trading: ${compactUsd(market.volume24hUsd)} volume in 24h` });
  }

  if (security) {
    if (security.freezeAuthority === true) {
      flags.push(verified
        ? { id: "freeze", severity: "info", label: "Issuer can freeze accounts (normal for verified stablecoins)" }
        : { id: "freeze", severity: "high", label: "Issuer can freeze your tokens" });
    }
    if (security.mintAuthority === true) {
      flags.push(verified
        ? { id: "mint", severity: "info", label: "Issuer can mint new supply (token is verified)" }
        : { id: "mint", severity: "medium", label: "Issuer can still mint new supply" });
    }
    if (!verified && security.top10HoldersPercent !== null && security.top10HoldersPercent > t.concentratedTop10Percent) {
      flags.push({ id: "holders", severity: "medium", label: `Top 10 holders own ${security.top10HoldersPercent.toFixed(0)}% of supply` });
    }
    if (security.gtScore !== null && security.gtScore < t.lowGtScore) {
      flags.push({ id: "gt-score", severity: "medium", label: `Low GeckoTerminal trust score (${security.gtScore.toFixed(0)}/100)` });
    }
    if (security.developerHoldingPercent !== null && security.developerHoldingPercent > t.developerHoldingPercent) {
      flags.push({ id: "developer", severity: "medium", label: `Developer holds ${security.developerHoldingPercent.toFixed(0)}% of supply` });
    }
  }

  const order: Record<Severity, number> = { high: 0, medium: 1, info: 2 };
  flags.sort((a, b) => order[a.severity] - order[b.severity]);
  const level: RiskLevel = flags.some((flag) => flag.severity === "high")
    ? "high"
    : flags.some((flag) => flag.severity === "medium") ? "medium" : "ok";
  return { level, flags };
}

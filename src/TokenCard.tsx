import { useEffect, useState } from "react";
import { ChevronDown, CircleAlert, ExternalLink, Info, LoaderCircle, ShieldAlert } from "lucide-react";
import { USDC_MINT } from "../shared/balances";
import type { RiskAssessment } from "../shared/risk";
import type { AssetResponse, TokenMarket, TokenSecurity } from "../shared/types";
import { shortAddress } from "./address";
import { fetchAsset, NATIVE_SOL_MINT } from "./coingecko";
import { percent, price, tokenAmount, usd } from "./format";
import SellPanel from "./SellPanel";


export interface SellContext {
  wallet: string;
  onSold: () => void;
}

export interface TokenRow {
  mint: string;
  symbol: string;
  name: string;
  amount: string;
  raw: string;
  decimals: number;
  valueUsd: number | null;
  market?: TokenMarket;
  security?: TokenSecurity;
  risk: RiskAssessment;
}

const LEVEL_LABEL = { high: "High risk", medium: "Caution", ok: "No flags", unknown: "Untracked" } as const;

function TokenAvatar({ row }: { row: TokenRow }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = row.market?.imageUrl;
  if (imageUrl && !failed) {
    return <img className="token-avatar" src={imageUrl} alt="" width={44} height={44} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  return <span className="token-avatar token-avatar-fallback">{row.symbol ? row.symbol.slice(0, 1).toUpperCase() : "?"}</span>;
}

const yesNo = (value: boolean | null | undefined, yes: string, no: string) =>
  value === null || value === undefined ? "Not reported" : value ? yes : no;

function TokenDetail({ row, sell }: { row: TokenRow; sell?: SellContext }) {
  const [asset, setAsset] = useState<AssetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const hasMarket = Boolean(row.market);
  useEffect(() => {
    let active = true;
    if (!hasMarket) {
      setLoading(false);
      return;
    }
    fetchAsset(row.mint)
      .then((result) => { if (active) setAsset(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load token details."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [row.mint, hasMarket]);

  const market = row.market;
  const security = asset?.security ?? row.security;
  const geckoAddress = market?.address ?? row.mint;

  return (
    <div className="token-detail">
      {row.risk.flags.length > 0 && (
        <ul className="flag-list">
          {row.risk.flags.map((flag) => (
            <li key={flag.id} className={`flag flag-${flag.severity}`}>
              {flag.severity === "info" ? <Info size={14} /> : flag.severity === "high" ? <ShieldAlert size={14} /> : <CircleAlert size={14} />}
              <span>{flag.label}</span>
            </li>
          ))}
        </ul>
      )}

      {sell && market && row.mint !== USDC_MINT && (
        <SellPanel
          mint={row.mint}
          symbol={row.symbol || shortAddress(row.mint)}
          raw={row.raw}
          decimals={row.decimals}
          priceUsd={market.priceUsd}
          wallet={sell.wallet}
          onSold={sell.onSold}
        />
      )}

      {market && (
        <div className="detail-grid">
          <div><span>Price</span><strong>{price(market.priceUsd)}</strong></div>
          <div><span>24h change</span><strong>{percent(market.priceChange24h)}</strong></div>
          <div><span>Liquidity (all pools)</span><strong>{usd(market.liquidityUsd, true)}</strong></div>
          <div><span>24h volume</span><strong>{usd(market.volume24hUsd, true)}</strong></div>
          <div><span>Market cap</span><strong>{usd(market.marketCapUsd ?? market.fdvUsd, true)}</strong></div>
          <div><span>Holders</span><strong>{security?.holderCount?.toLocaleString("en-US") ?? "—"}</strong></div>
          <div><span>Top 10 holders</span><strong>{security?.top10HoldersPercent == null ? "—" : `${security.top10HoldersPercent.toFixed(1)}%`}</strong></div>
          <div><span>GeckoTerminal score</span><strong>{security?.gtScore == null ? "—" : `${security.gtScore.toFixed(0)}/100`}</strong></div>
          <div><span>Mint authority</span><strong>{yesNo(security?.mintAuthority, "Active", "Renounced")}</strong></div>
          <div><span>Freeze authority</span><strong>{yesNo(security?.freezeAuthority, "Active", "Renounced")}</strong></div>
          <div><span>Honeypot check</span><strong>{yesNo(security?.honeypot, "Flagged", "Not flagged")}</strong></div>
          <div><span>Verified</span><strong>{yesNo(security?.gtVerified, "Yes", "No")}</strong></div>
        </div>
      )}

      {loading && <div className="detail-loading"><LoaderCircle size={15} className="spin" /> Loading pools and security data…</div>}
      {error && <div className="detail-error">{error}</div>}
      {asset && asset.pools.length > 0 && (
        <div className="pool-list">
          <h3 className="detail-heading">Where it trades</h3>
          {asset.pools.map((pool) => (
            <a key={pool.address} className="pool-row" href={`https://www.geckoterminal.com/solana/pools/${pool.address}`} target="_blank" rel="noreferrer">
              <span><strong>{pool.name || shortAddress(pool.address)}</strong><small>{pool.dex || "DEX"}</small></span>
              <span><strong>{usd(pool.liquidityUsd, true)}</strong><small>liquidity</small></span>
            </a>
          ))}
        </div>
      )}

      <div className="detail-footer">
        <span className="mint-label">{row.mint === NATIVE_SOL_MINT ? "Native SOL" : row.mint}</span>
        {market && (
          <a href={market.coingeckoId ? `https://www.coingecko.com/en/coins/${market.coingeckoId}` : `https://www.geckoterminal.com/solana/tokens/${geckoAddress}`} target="_blank" rel="noreferrer">
            View on {market.coingeckoId ? "CoinGecko" : "GeckoTerminal"} <ExternalLink size={12} />
          </a>
        )}
      </div>
    </div>
  );
}

export default function TokenCard({ row, open, onToggle, sell }: { row: TokenRow; open: boolean; onToggle: () => void; sell?: SellContext }) {
  const change = row.market?.priceChange24h ?? null;
  const topFlag = row.risk.flags.find((flag) => flag.severity !== "info");
  const liquidity = row.market?.liquidityUsd ?? null;
  const paperValue = row.valueUsd !== null && liquidity !== null && row.valueUsd > liquidity;
  return (
    <article id={`token-${row.mint}`} className={`token-card level-${row.risk.level} ${open ? "token-card-open" : ""}`}>
      <button className="token-card-main" onClick={onToggle} aria-expanded={open}>
        <TokenAvatar row={row} />
        <span className="token-card-id">
          <strong>{row.symbol || shortAddress(row.mint)}</strong>
          <small>{tokenAmount(row.amount, row.decimals)} {row.symbol}</small>
        </span>
        <span className="token-card-value">
          <strong>{usd(row.valueUsd)}</strong>
          <small className={change === null ? "" : change < 0 ? "negative" : "positive"}>{change === null ? "—" : percent(change)}</small>
        </span>
        <ChevronDown size={16} className="token-card-chevron" />
      </button>
      {(row.risk.level === "high" || row.risk.level === "medium") && (
        <div className="token-card-risk">
          <span className={`tag ${row.risk.level === "high" ? "tag-danger" : "tag-warn"}`}>{LEVEL_LABEL[row.risk.level]}</span>
          {paperValue && <span className="tag tag-white" title="Worth more than all the liquidity in its pools: you could not sell it for this value.">Paper value</span>}
          <span className="token-card-reason">{topFlag?.label}</span>
        </div>
      )}
      {open && <TokenDetail row={row} sell={sell} />}
    </article>
  );
}

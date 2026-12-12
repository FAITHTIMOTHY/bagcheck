import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, ChevronDown, LoaderCircle, RefreshCw, Send, ShieldCheck } from "lucide-react";
import { assessToken, type RiskLevel } from "../shared/risk";
import type { TokenMarket, TokenSecurity } from "../shared/types";
import { shortAddress } from "./address";
import { requestTelegramLink } from "./alerts";
import { fetchWalletTokens, type TokenHolding } from "./assets";
import { fetchMarket, fetchSecurity } from "./coingecko";
import { timeOfDay, usd } from "./format";
import TokenCard, { type TokenRow } from "./TokenCard";

const REFRESH_MS = 60_000;
const SECURITY_SCAN_LIMIT = 40;
const MAX_PRICED_TOKENS = 500;
/** Large totals in compact form ($564.8M) so they fit on a phone. */
const summaryUsd = (value: number) => usd(value, value >= 1_000_000);
const LEVEL_ORDER: Record<RiskLevel, number> = { high: 0, medium: 1, ok: 2, unknown: 3 };

type Phase = "balances" | "market" | "security" | "done";
type Filter = "all" | "attention";

interface DashboardProps {
  address: string;
  owned: boolean;
  onSignIn: () => void;
  signingIn: boolean;
  focusToken: string;
  canSell: boolean;
}

function AlertsCard({ address }: { address: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      setLink(await requestTelegramLink(address));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not set up alerts.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="alerts-card">
      <div className="alerts-card-copy">
        <span className="alerts-icon"><Send size={16} /></span>
        <span>
          <strong>Risk alerts on Telegram</strong>
          <small>Get a message within a minute when a token you hold turns high-risk: liquidity pulled, a crash, a honeypot or freeze flag.</small>
        </span>
      </div>
      {link ? (
        <a className="button button-small button-primary" href={link} target="_blank" rel="noreferrer"><Send size={14} /> Open Telegram and press Start</a>
      ) : (
        <button className="button button-small button-primary" onClick={() => void start()} disabled={busy}>
          <Bell size={14} /> {busy ? "Confirm in your wallet…" : "Get Telegram alerts"}
        </button>
      )}
      {link && <small className="alerts-note">The link works once and expires in 15 minutes.</small>}
      {error && <small className="alerts-error" role="alert">{error}</small>}
    </section>
  );
}

export default function Dashboard({ address, owned, onSignIn, signingIn, focusToken, canSell }: DashboardProps) {
  const [holdings, setHoldings] = useState<TokenHolding[] | null>(null);
  const [market, setMarket] = useState<Record<string, TokenMarket>>({});
  const [security, setSecurity] = useState<Record<string, TokenSecurity>>({});
  const [phase, setPhase] = useState<Phase>("balances");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [openMint, setOpenMint] = useState(focusToken);
  const scrolledTo = useRef("");
  const [showUntracked, setShowUntracked] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const running = useRef(false);

  useEffect(() => {
    setHoldings(null);
    setMarket({});
    setSecurity({});
    setPhase("balances");
    setError("");
    setNotice("");
    setUpdatedAt(null);
    setOpenMint(focusToken);
    setShowUntracked(false);
    scrolledTo.current = "";
  }, [address, focusToken]);

  // Alert links (?token=) open that token's card and scroll to it once it has rendered.
  useEffect(() => {
    if (!focusToken || scrolledTo.current === focusToken || !holdings) return;
    const row = holdings.find((holding) => holding.mint === focusToken);
    if (!row) return;
    if (!market[focusToken]) setShowUntracked(true);
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`token-${focusToken}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      scrolledTo.current = focusToken;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusToken, holdings, market, phase]);

  useEffect(() => {
    let active = true;

    const run = async () => {
      if (running.current) return;
      running.current = true;
      try {
        const nextHoldings = await fetchWalletTokens(address);
        if (!active) return;
        setHoldings(nextHoldings);
        setError("");
        if (!nextHoldings.length) {
          setPhase("done");
          setUpdatedAt(new Date());
          return;
        }

        setPhase((current) => (current === "balances" ? "market" : current));
        const nextMarket = await fetchMarket(nextHoldings.slice(0, MAX_PRICED_TOKENS).map((holding) => holding.mint));
        if (!active) return;
        setMarket(nextMarket.tokens);
        const notices = [...nextMarket.errors];
        if (nextHoldings.length > MAX_PRICED_TOKENS) {
          notices.push(`This wallet holds ${nextHoldings.length.toLocaleString("en-US")} tokens; BagCheck prices the first ${MAX_PRICED_TOKENS}. Most of the rest are usually spam airdrops.`);
        }

        const valueOf = (holding: TokenHolding) => Number(holding.amount) * (nextMarket.tokens[holding.mint]?.priceUsd ?? 0);
        const toScan = nextHoldings
          .filter((holding) => nextMarket.tokens[holding.mint]?.priceUsd != null)
          .sort((a, b) => valueOf(b) - valueOf(a))
          .slice(0, SECURITY_SCAN_LIMIT)
          .map((holding) => holding.mint);
        setPhase((current) => (current === "market" ? "security" : current));
        try {
          const nextSecurity = await fetchSecurity(toScan);
          if (active) setSecurity(nextSecurity);
        } catch (reason) {
          notices.push(reason instanceof Error ? reason.message : "Security checks are temporarily unavailable.");
        }
        if (!active) return;
        setNotice([...new Set(notices)].join(" "));
        setPhase("done");
        setUpdatedAt(new Date());
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Could not load this wallet.");
          setPhase("done");
        }
      } finally {
        running.current = false;
      }
    };

    void run();
    const timer = window.setInterval(() => void run(), REFRESH_MS);
    return () => {
      active = false;
      running.current = false;
      window.clearInterval(timer);
    };
  }, [address, refreshKey]);

  const rows = useMemo<TokenRow[]>(() => (holdings ?? []).map((holding) => {
    const tokenMarket = market[holding.mint];
    const tokenSecurity = security[holding.mint];
    const priceUsd = tokenMarket?.priceUsd ?? null;
    const valueUsd = priceUsd === null ? null : Number(holding.amount) * priceUsd;
    return {
      mint: holding.mint,
      symbol: holding.symbol || tokenMarket?.symbol || "",
      name: tokenMarket?.name ?? "",
      amount: holding.amount,
      raw: holding.raw,
      decimals: holding.decimals,
      valueUsd,
      market: tokenMarket,
      security: tokenSecurity,
      risk: assessToken(valueUsd, tokenMarket, tokenSecurity),
    };
  }).sort((a, b) => LEVEL_ORDER[a.risk.level] - LEVEL_ORDER[b.risk.level] || (b.valueUsd ?? 0) - (a.valueUsd ?? 0)),
  [holdings, market, security]);

  const tracked = rows.filter((row) => row.risk.level !== "unknown");
  const untracked = rows.filter((row) => row.risk.level === "unknown");
  const attention = tracked.filter((row) => row.risk.level === "high" || row.risk.level === "medium");
  const visible = filter === "attention" ? attention : tracked;
  const totalValue = tracked.reduce((sum, row) => sum + (row.valueUsd ?? 0), 0);
  const attentionValue = attention.reduce((sum, row) => sum + (row.valueUsd ?? 0), 0);
  const marketReady = phase === "security" || phase === "done";
  const loadingFirst = holdings === null && !error;

  const toggle = (mint: string) => setOpenMint((current) => (current === mint ? "" : mint));
  const sellContext = canSell ? { wallet: address, onSold: () => setRefreshKey((key) => key + 1) } : undefined;

  return (
    <main className="dashboard">
      <section className="wallet-strip">
        <div>
          <strong className="wallet-strip-address" title={address}>{shortAddress(address)}</strong>
          <span className={`tag ${owned ? "tag-accent" : "tag-white"}`}>{owned ? "Your wallet" : "Read-only view"}</span>
        </div>
        <button className="icon-button" onClick={() => setRefreshKey((key) => key + 1)} disabled={phase !== "done"} aria-label="Refresh">
          <RefreshCw size={16} className={phase !== "done" ? "spin" : ""} />
        </button>
      </section>

      <section className="summary">
        <div className="summary-main">
          <span>Portfolio value</span>
          <strong>{marketReady ? summaryUsd(totalValue) : "—"}</strong>
          <small>{tracked.length} of {rows.length} tokens priced by CoinGecko</small>
        </div>
        <div className={`summary-risk ${attention.length ? "summary-risk-alert" : ""}`}>
          <span>Needs attention</span>
          <strong>{marketReady ? attention.length : "—"}</strong>
          <small>{marketReady ? `${summaryUsd(attentionValue)} exposed` : "Checking…"}</small>
        </div>
      </section>

      {owned && <AlertsCard address={address} />}

      {!owned && (
        <section className="callout">
          <span>Anyone can view a wallet's public balances. Sign in with this wallet to prove it's yours.</span>
          <button className="button button-small button-primary" onClick={onSignIn} disabled={signingIn}>{signingIn ? "Check your wallet…" : "Sign in"}</button>
        </section>
      )}

      {error && <div className="banner banner-error" role="alert">{error}</div>}
      {notice && !error && <div className="banner banner-notice">{notice}</div>}

      <section className="token-section">
        <div className="segmented" role="tablist" aria-label="Filter tokens">
          <button role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")}>All <span>{tracked.length}</span></button>
          <button role="tab" aria-selected={filter === "attention"} onClick={() => setFilter("attention")}>Needs attention <span>{attention.length}</span></button>
        </div>

        {loadingFirst ? (
          <div className="state"><LoaderCircle size={22} className="spin" /><strong>Reading wallet balances…</strong></div>
        ) : holdings && !holdings.length ? (
          <div className="state"><strong>No tokens found</strong><span>This wallet holds no SOL or SPL tokens.</span></div>
        ) : !marketReady ? (
          <div className="state"><LoaderCircle size={22} className="spin" /><strong>Pricing {holdings?.length ?? 0} tokens with CoinGecko…</strong></div>
        ) : visible.length ? (
          <div className="token-list">
            {phase === "security" && <div className="scan-note"><LoaderCircle size={13} className="spin" /> Running security checks…</div>}
            {visible.map((row) => <TokenCard key={row.mint} row={row} open={openMint === row.mint} onToggle={() => toggle(row.mint)} sell={sellContext} />)}
          </div>
        ) : (
          <div className="state"><ShieldCheck size={22} /><strong>{filter === "attention" ? "Nothing needs attention" : "No priced tokens"}</strong>
            <span>{filter === "attention" ? "None of your priced tokens triggered a risk rule." : "CoinGecko has no market data for this wallet's tokens."}</span></div>
        )}

        {marketReady && untracked.length > 0 && (
          <div className="untracked">
            <button className="untracked-toggle" onClick={() => setShowUntracked((open) => !open)} aria-expanded={showUntracked}>
              <span>{untracked.length} untracked {untracked.length === 1 ? "token" : "tokens"}</span>
              <small>No CoinGecko price: often spam airdrops or dead tokens</small>
              <ChevronDown size={16} className={showUntracked ? "rotated" : ""} />
            </button>
            {showUntracked && (
              <div className="token-list">
                {untracked.map((row) => <TokenCard key={row.mint} row={row} open={openMint === row.mint} onToggle={() => toggle(row.mint)} sell={sellContext} />)}
              </div>
            )}
          </div>
        )}
      </section>

      <p className="data-note">
        {updatedAt ? `Updated at ${timeOfDay(updatedAt)} and every minute after. ` : ""}
        Risk flags are rule-based signals from CoinGecko on-chain data, not financial advice.
      </p>
    </main>
  );
}

import { useState } from "react";
import { ArrowDownUp, CircleCheck, ExternalLink, LoaderCircle } from "lucide-react";
import { formatRaw, NATIVE_SOL_MINT } from "../shared/balances";
import { tokenAmount, usd } from "./format";
import { quoteSell, signAndExecute, type SellQuote, type SellResult } from "./sell";

const PERCENTS = [25, 50, 100] as const;
const SOL_FEE_RESERVE = 10_000_000n; // keep 0.01 SOL for network fees
const QUOTE_MAX_AGE_MS = 25_000;
const USDC_DECIMALS = 6;

type Phase = "idle" | "quoting" | "signing" | "done";

interface SellPanelProps {
  mint: string;
  symbol: string;
  raw: string;
  decimals: number;
  priceUsd: number | null;
  wallet: string;
  onSold: () => void;
}

const usdcAmount = (raw: string) => Number(formatRaw(BigInt(raw), USDC_DECIMALS));

export default function SellPanel({ mint, symbol, raw, decimals, priceUsd, wallet, onSold }: SellPanelProps) {
  const [percent, setPercent] = useState<number | null>(null);
  const [quote, setQuote] = useState<SellQuote | null>(null);
  const [quotedAt, setQuotedAt] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<SellResult | null>(null);

  const balance = BigInt(raw);
  const sellable = mint === NATIVE_SOL_MINT ? balance - SOL_FEE_RESERVE : balance;
  const amountFor = (pct: number) => (sellable * BigInt(pct)) / 100n;

  const fetchQuote = async (pct: number) => {
    setPercent(pct);
    setPhase("quoting");
    setError("");
    setNotice("");
    setQuote(null);
    try {
      const next = await quoteSell(mint, amountFor(pct), wallet);
      setQuote(next);
      setQuotedAt(Date.now());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not get a quote.");
    } finally {
      setPhase("idle");
    }
  };

  const confirm = async () => {
    if (!quote || percent === null) return;
    if (Date.now() - quotedAt > QUOTE_MAX_AGE_MS) {
      await fetchQuote(percent);
      setNotice("The quote was refreshed with the latest price. Check it and confirm again.");
      return;
    }
    setPhase("signing");
    setError("");
    try {
      setResult(await signAndExecute(quote, wallet));
      setPhase("done");
      window.setTimeout(onSold, 2_500);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "The sale did not complete.";
      setError(/reject|cancel|denied/i.test(message) ? "You cancelled in your wallet. Nothing was sold." : message);
      setPhase("idle");
    }
  };

  if (sellable <= 0n) {
    return <div className="sell-panel"><span className="sell-title"><ArrowDownUp size={15} /> Sell to USDC</span><small className="sell-muted">Keep this SOL: it pays your network fees.</small></div>;
  }

  if (phase === "done" && result) {
    const received = result.outAmount ? usdcAmount(result.outAmount) : quote ? usdcAmount(quote.outAmount) : null;
    return (
      <div className="sell-panel sell-done">
        <span className="sell-title"><CircleCheck size={16} /> Sold{received !== null ? `: received ${usd(received)} USDC` : ""}</span>
        <a href={`https://solscan.io/tx/${result.signature}`} target="_blank" rel="noreferrer">View transaction <ExternalLink size={12} /></a>
      </div>
    );
  }

  const sellAmount = percent === null ? null : formatRaw(amountFor(percent), decimals);
  const received = quote ? usdcAmount(quote.outAmount) : null;
  const minimum = quote ? usdcAmount(quote.minOutAmount) : null;
  const geckoValue = sellAmount !== null && priceUsd !== null ? Number(sellAmount) * priceUsd : null;
  const gap = received !== null && geckoValue ? ((geckoValue - received) / geckoValue) * 100 : null;
  const gapLevel = gap === null ? "" : gap > 10 ? "gap-high" : gap > 3 ? "gap-medium" : "gap-ok";

  return (
    <div className="sell-panel">
      <span className="sell-title"><ArrowDownUp size={15} /> Sell to USDC</span>
      <div className="sell-percents" role="group" aria-label="Amount to sell">
        {PERCENTS.map((pct) => (
          <button key={pct} className={percent === pct ? "selected" : ""} onClick={() => void fetchQuote(pct)} disabled={phase !== "idle"}>
            {pct === 100 ? (mint === NATIVE_SOL_MINT ? "Max" : "All") : `${pct}%`}
          </button>
        ))}
      </div>

      {phase === "quoting" && <div className="sell-muted"><LoaderCircle size={14} className="spin" /> Finding the best price on Jupiter…</div>}

      {quote && sellAmount !== null && phase !== "quoting" && (
        <>
          <dl className="sell-quote">
            <div><dt>You sell</dt><dd>{tokenAmount(sellAmount, decimals)} {symbol}</dd></div>
            <div><dt>You receive</dt><dd><strong>{usd(received)} USDC</strong></dd></div>
            <div><dt>Worst case</dt><dd>{usd(minimum)} ({(quote.slippageBps / 100).toFixed(2)}% slippage limit)</dd></div>
            <div><dt>CoinGecko value</dt><dd>{usd(geckoValue)}</dd></div>
          </dl>
          {gap !== null && (
            <div className={`sell-gap ${gapLevel}`}>
              {gap > 10
                ? `You'd get ${gap.toFixed(1)}% less than CoinGecko's price. Liquidity is too thin for this size; consider selling less.`
                : gap > 3
                  ? `${gap.toFixed(1)}% below CoinGecko's price because of limited liquidity.`
                  : "In line with CoinGecko's price."}
            </div>
          )}
          <small className="sell-muted">
            Routed by Jupiter through {quote.route.join(" and ") || "its best route"}.{quote.feeBps ? ` Jupiter's fee is ${(quote.feeBps / 100).toFixed(2)}%.` : ""}
          </small>
          <button className="button button-full button-primary sell-confirm" onClick={() => void confirm()} disabled={phase !== "idle"}>
            {phase === "signing" ? <><LoaderCircle size={15} className="spin" /> Confirm in your wallet…</> : `Sell for ${usd(received)}`}
          </button>
        </>
      )}

      {notice && <div className="sell-notice">{notice}</div>}
      {error && <div className="sell-error" role="alert">{error}</div>}
    </div>
  );
}

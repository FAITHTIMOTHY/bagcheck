import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Bell, ScanSearch, ShieldAlert, Wallet } from "lucide-react";
import { isSolanaAddress } from "./address";
import Brand from "./Brand";
import BagScene from "./BagScene";
import InstallApp from "./InstallApp";

interface LandingPageProps {
  onScan: (address: string) => void;
  onConnect: () => void;
  connecting: boolean;
  error: string;
  signedInAddress: string;
}

const BAD_ADDRESS = "That isn't a Solana wallet address. It should be 32 to 44 letters and numbers.";

/** A static, labelled preview of the app inside a phone frame, so visitors see the output before pasting anything. */
function PhonePreview() {
  return (
    <figure className="stage" aria-label="Example of a checked wallet">
      <div className="phone">
        <div className="phone-notch" aria-hidden="true" />
        <div className="phone-screen">
          <span className="tag tag-white phone-example">Example</span>
          <div className="phone-summary">
            <div><span>Portfolio</span><strong>$8,412</strong></div>
            <div className="phone-summary-alert"><span>Needs attention</span><strong>2</strong></div>
          </div>
          <div className="phone-token phone-token-high">
            <div className="phone-token-top">
              <span className="example-avatar" aria-hidden="true">F</span>
              <span className="example-id"><strong>FROGZ</strong><small>48,200 FROGZ</small></span>
              <span className="example-value"><strong>$1,240</strong><small className="chip chip-down">−38.4%</small></span>
            </div>
            <span className="tag tag-danger">High risk</span>
            <ul className="flag-list">
              <li className="flag flag-high"><ShieldAlert size={15} /> Liquidity fell 62% in 9 min ($41K to $15.6K)</li>
              <li className="flag flag-high"><ShieldAlert size={15} /> Issuer can freeze your tokens</li>
              <li className="flag flag-medium"><ShieldAlert size={15} /> Top 10 holders own 81% of supply</li>
            </ul>
          </div>
          <div className="phone-token">
            <div className="phone-token-top">
              <span className="example-avatar example-avatar-sol" aria-hidden="true">S</span>
              <span className="example-id"><strong>SOL</strong><small>31.2 SOL</small></span>
              <span className="example-value"><strong>$6,902</strong><small className="chip chip-up">+2.1%</small></span>
            </div>
          </div>
        </div>
      </div>
      <span className="stage-sticker" aria-hidden="true"><Bell size={34} strokeWidth={2.4} /></span>
      <div className="tg-message" aria-label="Example Telegram alert">
        <span className="tg-head"><span className="tg-from">BagCheck alerts</span><span className="tag tag-white">Example</span></span>
        <strong>FROGZ turned high-risk</strong>
        <span>Liquidity fell 62% in 9 min ($41K to $15.6K). Your balance: $1,240.</span>
        <span className="tg-buttons" aria-label="The real alert has two buttons: Open in BagCheck and Sell in Phantom"><span aria-hidden="true">Open in BagCheck</span><span aria-hidden="true">Sell in Phantom</span></span>
      </div>
      <figcaption>Each flag names the number behind it, taken from CoinGecko on-chain data.</figcaption>
    </figure>
  );
}

export default function LandingPage({ onScan, onConnect, connecting, error, signedInAddress }: LandingPageProps) {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = input.trim();
    if (!isSolanaAddress(address)) {
      setInputError(BAD_ADDRESS);
      inputRef.current?.focus();
      return;
    }
    setInputError("");
    onScan(address);
  };

  const backToForm = () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="landing">
      <header className="landing-top">
        <Brand />
        <nav className="landing-nav" aria-label="On this page">
          <a href="#preview">What you see</a>
          <a href="#how">How it works</a>
        </nav>
        {signedInAddress
          ? <button className="button button-small button-plain" onClick={() => onScan(signedInAddress)}>Open my wallet <ArrowRight size={16} /></button>
          : <button className="button button-small button-plain" onClick={onConnect} disabled={connecting}><Wallet size={16} /> {connecting ? "Check your wallet…" : "Sign in"}</button>}
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1>Know which of your tokens <span className="marked">can hurt you.</span></h1>
            <p className="lede">
              Paste any Solana wallet. BagCheck prices every token in it with CoinGecko on-chain data and checks
              liquidity, trading, holders and what the issuer can still do.
            </p>

            <form className="scan-form" onSubmit={submit} noValidate>
              <label htmlFor="wallet-input" className="sr-only">Solana wallet address</label>
              <div className="scan-pill">
                <Wallet size={20} aria-hidden="true" className="scan-pill-icon" />
                <input
                  id="wallet-input"
                  ref={inputRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onBlur={() => input.trim() && !isSolanaAddress(input.trim()) && setInputError(BAD_ADDRESS)}
                  placeholder="Paste a Solana wallet address"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-invalid={Boolean(inputError)}
                  aria-describedby={inputError ? "wallet-error" : undefined}
                />
                <button className="button button-primary" type="submit">Check wallet</button>
              </div>
              {inputError && <p className="field-error" id="wallet-error" role="alert">{inputError}</p>}
            </form>

            <p className="hero-alt">
              Or <button className="link-button" onClick={onConnect} disabled={connecting}>
                {connecting ? "approve the sign-in in your wallet…" : "sign in with your wallet"}
              </button> to get alerts and sell from the app. Signing in never authorizes a transaction.
            </p>
            {error && <p className="field-error" role="alert">{error}</p>}
          </div>
          <BagScene />
        </section>

        <section className="preview" id="preview" aria-labelledby="preview-heading">
          <h2 id="preview-heading">What's in your bag?</h2>
          <p className="section-lede">Every token priced, the risky ones sorted to the top, and a Telegram message the minute one turns.</p>
          <PhonePreview />
        </section>

        <section className="how" id="how" aria-labelledby="how-heading">
          <h2 id="how-heading">Check, get warned, get out</h2>
          <ol className="how-steps">
            <li className="how-step">
              <span className="icon-tile"><ScanSearch size={24} /></span>
              <h3>Check what you hold</h3>
              <p>SOL, SPL and Token-2022 balances are priced through CoinGecko's on-chain coverage of millions of Solana tokens. Tokens with no market at all are set aside, since most are spam airdrops.</p>
            </li>
            <li className="how-step how-step-main">
              <span className="icon-tile"><Bell size={24} /></span>
              <h3>Get a Telegram message when one turns bad</h3>
              <p>BagCheck rechecks your wallet every minute. You hear about it once, not every minute, when:</p>
              <ul className="trigger-list">
                <li>a pool loses 30% of its liquidity within 15 minutes</li>
                <li>the price falls 30% in a day</li>
                <li>a honeypot or freeze flag appears</li>
              </ul>
            </li>
            <li className="how-step">
              <span className="icon-tile"><ArrowRight size={24} /></span>
              <h3>Sell to USDC from the alert</h3>
              <p>The alert opens the token with a sell panel ready: 25%, half or all. Jupiter's quote sits next to CoinGecko's price, so a thin market can't surprise you.</p>
            </li>
          </ol>
        </section>

        <section className="closing">
          <h2>Find your riskiest token in under a minute.</h2>
          <p>No sign-up to look. Sign in only when you want alerts or to sell.</p>
          <button className="button button-lime" onClick={backToForm}><ScanSearch size={18} /> Check a wallet</button>
        </section>
      </main>

      <footer className="footer">
        <Brand />
        <span>Market data from <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>. Balances from Solana mainnet. Swaps by Jupiter.</span>
        <InstallApp />
      </footer>
    </div>
  );
}

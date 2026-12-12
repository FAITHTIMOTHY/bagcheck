# BagCheck

**Know which of your Solana tokens can hurt you.** Paste any Solana wallet. BagCheck prices every token in it with CoinGecko on-chain data and flags the risky ones: thin or draining liquidity, dead trading, concentrated holders, and issuers that can still mint or freeze. Link the wallet to Telegram and BagCheck rechecks it every minute, messaging you when a token turns high-risk. From that message you can sell to USDC in a couple of taps.

Built for *Long Tail: a CoinGecko API Hackathon on Solana*.

![BagCheck landing page](docs/screenshots/landing.png)

| Risk dashboard for a real wallet | Token detail on a phone |
|---|---|
| ![Dashboard listing tokens flagged high-risk](docs/screenshots/dashboard.png) | ![Token detail with CoinGecko metrics](docs/screenshots/token-detail-phone.png) |

## What it does

1. **Check a wallet.** Paste an address or sign in with Phantom. Every SOL, SPL and Token-2022 balance is priced through CoinGecko's on-chain data. Tokens with no market at all are set aside, since most are spam airdrops. Risky tokens sort to the top, each with the reason in plain words and the number behind it.
2. **Get warned.** Sign one message to link the wallet to the Telegram bot. A server job rechecks linked wallets every minute and sends one message when a token turns high-risk, for example when a pool loses 30% of its liquidity within 15 minutes. It doesn't repeat the message every minute.
3. **Get out.** The alert opens the token with a sell panel ready (25%, 50% or all). Before you sign, Jupiter's quote is shown next to CoinGecko's price. The gap turns amber above 3% and red above 10%, so a thin market can't surprise you.

## How the CoinGecko API is used

CoinGecko is the source of every price and every risk signal. All calls go through a server-side proxy (`server/coingecko.ts`), so the API key never reaches the browser. Responses are cached in memory with a short time limit, and repeated identical requests are merged.

| Endpoint (Pro API, on-chain) | Used for |
|---|---|
| `/onchain/networks/solana/tokens/multi/{addresses}` | Price, liquidity across pools, 24h volume, market cap and logo for up to 30 tokens per call. A large wallet runs batches in parallel. |
| `/onchain/simple/networks/solana/token_price/{addresses}?include_24hr_price_change=true` | 24-hour price change, used for the crash and drop rules. |
| `/onchain/networks/solana/tokens/{address}/info` | Security signals: mint and freeze authority, honeypot check, holder count, top-10 holder share, GeckoTerminal score, developer holdings, verification. |
| `/onchain/networks/solana/tokens/{address}/pools?sort=h24_volume_usd_liquidity_desc&include=dex` | The top pools a token trades in, with their DEX and liquidity ("Where it trades"). |

These fields feed the rule-based checks in `shared/risk.ts`:

| Rule | Caution | High risk |
|---|---|---|
| Liquidity across all pools | under $100K | under $10K |
| Exit impact (your balance ÷ liquidity) | 2% or more | 10% or more |
| 24-hour price change | −15% | −30% |
| Liquidity drain (alerts only) | | 30% drop within 15 minutes from a peak of $5K or more |
| 24-hour volume | under $1K | |
| Freeze authority | | still active and the token isn't verified |
| Mint authority | still active and the token isn't verified | |
| Top 10 holders | over 70% and the token isn't verified | |
| GeckoTerminal score | under 30 | |
| Developer holdings | over 20% | |
| Honeypot | | reported by CoinGecko |

The alert job keeps each token's liquidity readings for 20 minutes in Redis, which is how it spots a drain while it is happening. CoinGecko is credited wherever its data appears in the app.

## How Solana is used

- **Balances.** The server reads the wallet from Solana mainnet with `getBalance` and `getTokenAccountsByOwner` for both the SPL Token and Token-2022 programs. Amounts are kept exact (BigInt from raw amounts). The RPC proxy (`server/rpc.ts`) allows only those two methods and retries when the RPC is rate-limited.
- **Wallet sign-in and alert linking.** Phantom signs a plain message, never a transaction. To link Telegram, the server rebuilds the exact message, checks its nonce and that it is under 5 minutes old, and verifies the ed25519 signature (`server/verify.ts`) before connecting the wallet to the chat.
- **Selling.** `server/swap.ts` gets a sell-to-USDC order from Jupiter's Ultra API. The browser deserialises the `VersionedTransaction` with `@solana/web3.js` and checks that the connected wallet is the one being viewed. The wallet then signs, and Jupiter lands the transaction. The result links to Solscan.
- **On the go.** Alert buttons open the token in BagCheck or straight inside Phantom's in-app browser (Phantom universal link), so you can sell from your phone without copying anything.

## Run it locally

You need Node.js 20.6 or newer and a CoinGecko API key with access to the on-chain Pro endpoints.

```bash
git clone https://github.com/FAITHTIMOTHY/bagcheck.git
cd bagcheck
npm install
cp .env.example .env.local      # Windows PowerShell: Copy-Item .env.example .env.local
```

Open `.env.local` and set `COINGECKO_API_KEY`. That's enough to check wallets:

```bash
npm run dev
```

Then open http://localhost:5199 and paste any Solana wallet address.

`SOLANA_RPC_URL` is optional but recommended. Without it the app uses the public mainnet RPC, which rate-limits. A free Helius key works well.

### Telegram alerts (optional)

1. Create a bot with [@BotFather](https://t.me/BotFather) and put its token in `TELEGRAM_BOT_TOKEN`.
2. Create a free [Upstash Redis](https://upstash.com) database and copy its REST URL and token into `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
3. In a second terminal run `npm run worker`. It answers the bot and runs the alert check every minute.
4. In the app, sign in with Phantom, choose **Get Telegram alerts**, sign the message and press **Start** in Telegram.

### Selling (optional)

Selling needs nothing extra: sign in with Phantom on the wallet you are viewing, open a token and pick an amount. `JUPITER_API_KEY` is optional and moves requests to Jupiter's keyed endpoint.

## Deploy (Vercel)

1. Import the repo into Vercel. It detects Vite, and the `api/` folder becomes serverless functions.
2. Add the variables from `.env.example` to the project, including `APP_URL` (your deployment address), `CRON_SECRET` and `TELEGRAM_WEBHOOK_SECRET` (any long random strings).
3. Run `npm run telegram:webhook` once with those values in `.env.local` to point the bot at `/api/telegram`.
4. Call `GET /api/cron` every minute from a scheduler such as cron-job.org, with the header `Authorization: Bearer <CRON_SECRET>`.

## Project layout

```text
src/       React app: landing page, dashboard, token cards, sell panel, wallet sign-in
api/       Vercel functions: coingecko, rpc, swap, alerts, telegram webhook, cron
server/    Logic shared by the functions and the dev server (CoinGecko proxy and cache, RPC, Jupiter, Telegram, Redis, signature checks)
shared/    Code used on both sides: risk rules, balance reading, types
scripts/   Local alert worker and Telegram webhook setup
```

## Built during the hackathon

BagCheck began from an earlier prototype of mine, a Jupiter Perps risk terminal. During the build window I removed the perps and prediction-market code and rebuilt the project around CoinGecko and Solana. All of the following was built from 1 December:

- the wallet risk dashboard: CoinGecko pricing for every token, Token-2022 support, exact balances, the 500-token cap for very large wallets, and the security and pool lookups;
- the risk rules, including the live liquidity-drain rule;
- Telegram alerts: the bot, signed wallet linking, the Redis store, the every-minute check, cooldowns, and the webhook and cron endpoints;
- sell to USDC through Jupiter Ultra, with the quote compared against CoinGecko's price;
- the full design: landing page, animated baggage-belt illustration and mobile layouts.

## Security

- No secrets in the repo. `.env.local` is git-ignored and `.env.example` holds empty values.
- Every key (CoinGecko, RPC, Telegram, Redis, Jupiter) is read only on the server. Nothing secret uses a `VITE_` variable.
- Signing in or linking alerts signs a message, never a transaction. A sale only happens after you approve it in your own wallet.

Market data from [CoinGecko](https://www.coingecko.com/en/api). Balances from Solana mainnet. Swaps by Jupiter.

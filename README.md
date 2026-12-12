# BagCheck

Check your bags. BagCheck shows which tokens in a Solana wallet carry risk, using CoinGecko on-chain data: liquidity, trading activity, holder concentration and contract permissions.

Full README (setup, how CoinGecko and Solana are used, screenshots) is written on day 4.

## Run locally

Requirements: Node.js 18 or newer.

```powershell
npm install
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Set `COINGECKO_API_KEY` (and optionally `SOLANA_RPC_URL`) in `.env.local`. Both stay server-side.

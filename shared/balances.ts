// Reads a wallet's native SOL, SPL Token and Token-2022 balances. Shared by the browser
// (through /api/rpc) and the alert worker (calling the RPC directly).

export type RpcCall = (method: string, params: unknown[]) => Promise<unknown>;

export const NATIVE_SOL_MINT = "native:SOL";
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Native SOL is priced (and swapped) through the wrapped SOL mint. */
export const coingeckoAddress = (mint: string) => (mint === NATIVE_SOL_MINT ? WRAPPED_SOL_MINT : mint);

const TOKEN_PROGRAMS = [
  { address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", label: "SPL TOKEN" },
  { address: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", label: "TOKEN-2022" },
] as const;

const KNOWN_SYMBOLS: Record<string, string> = {
  [WRAPPED_SOL_MINT]: "wSOL",
  [USDC_MINT]: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};

export interface TokenHolding {
  mint: string;
  symbol: string;
  /** Human-readable amount, e.g. "12.5". */
  amount: string;
  /** Exact amount in base units, as a decimal string (use BigInt for math). */
  raw: string;
  decimals: number;
  program: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Formats base units as a decimal string without floating-point rounding. */
export function formatRaw(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const digits = (negative ? -raw : raw).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals) || "0";
  const fraction = decimals ? digits.slice(-decimals).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function parseTokenAccounts(payload: unknown, program: string): TokenHolding[] {
  if (!isRecord(payload) || !Array.isArray(payload.value)) {
    throw new Error("Solana RPC returned an unexpected token-account response.");
  }

  return payload.value.flatMap((entry: unknown) => {
    if (!isRecord(entry) || !isRecord(entry.account) || !isRecord(entry.account.data) ||
      !isRecord(entry.account.data.parsed) || !isRecord(entry.account.data.parsed.info)) return [];
    const info = entry.account.data.parsed.info;
    if (!isRecord(info) || !isRecord(info.tokenAmount) || typeof info.mint !== "string") return [];
    const raw = info.tokenAmount.amount;
    const decimals = info.tokenAmount.decimals;
    if (typeof raw !== "string" || !/^\d+$/.test(raw) || raw === "0" || typeof decimals !== "number") return [];
    return [{
      mint: info.mint,
      symbol: KNOWN_SYMBOLS[info.mint] ?? "",
      amount: formatRaw(BigInt(raw), decimals),
      raw,
      decimals,
      program,
    }];
  });
}

export async function readWalletTokens(rpc: RpcCall, owner: string): Promise<TokenHolding[]> {
  const [nativeBalance, ...tokenAccountResponses] = await Promise.all([
    rpc("getBalance", [owner, { commitment: "confirmed" }]),
    ...TOKEN_PROGRAMS.map(({ address }) => rpc("getTokenAccountsByOwner", [
      owner,
      { programId: address },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ])),
  ]);

  if (!isRecord(nativeBalance) || typeof nativeBalance.value !== "number") {
    throw new Error("Solana RPC returned an unexpected SOL balance.");
  }

  const holdings = tokenAccountResponses.flatMap((response, index) =>
    parseTokenAccounts(response, TOKEN_PROGRAMS[index].label),
  );
  const grouped = new Map<string, TokenHolding>();

  for (const token of holdings) {
    const current = grouped.get(token.mint);
    if (current) {
      const raw = BigInt(current.raw) + BigInt(token.raw);
      current.raw = raw.toString();
      current.amount = formatRaw(raw, current.decimals);
      current.program = current.program === token.program ? current.program : "SPL + TOKEN-2022";
    } else {
      grouped.set(token.mint, { ...token });
    }
  }

  if (nativeBalance.value > 0) {
    const lamports = BigInt(nativeBalance.value);
    grouped.set(NATIVE_SOL_MINT, {
      mint: NATIVE_SOL_MINT,
      symbol: "SOL",
      amount: formatRaw(lamports, 9),
      raw: lamports.toString(),
      decimals: 9,
      program: "NATIVE",
    });
  }

  // Known tokens (SOL, USDC, USDT) first so caps on huge wallets never drop them.
  return [...grouped.values()].sort((a, b) => Number(Boolean(b.symbol)) - Number(Boolean(a.symbol)) || a.symbol.localeCompare(b.symbol) || a.mint.localeCompare(b.mint));
}

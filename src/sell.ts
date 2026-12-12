import type { SellQuote, SellResult } from "../server/swap";
import { coingeckoAddress } from "../shared/balances";
import { getWalletProvider } from "./wallet";

export type { SellQuote, SellResult };

async function readJson<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error ?? `Request failed (HTTP ${response.status}).`);
  return payload;
}

export async function quoteSell(mint: string, amountRaw: bigint, wallet: string): Promise<SellQuote> {
  const query = new URLSearchParams({ inputMint: coingeckoAddress(mint), amount: amountRaw.toString(), taker: wallet });
  return readJson<SellQuote>(await fetch(`/api/swap?${query}`));
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Has the wallet sign Jupiter's transaction, then asks Jupiter to land it. */
export async function signAndExecute(quote: SellQuote, wallet: string): Promise<SellResult> {
  const provider = getWalletProvider();
  if (!provider?.signTransaction) throw new Error("This wallet can't sign transactions here. Open BagCheck in Phantom or Solflare.");
  const connected = (provider.publicKey ?? (await provider.connect()).publicKey).toBase58();
  if (connected !== wallet) {
    throw new Error(`Your wallet app is on ${connected.slice(0, 4)}…${connected.slice(-4)}. Switch it to this wallet, then retry.`);
  }

  const { VersionedTransaction } = await import("@solana/web3.js");
  const transaction = VersionedTransaction.deserialize(fromBase64(quote.transaction));
  const signed = await provider.signTransaction(transaction);

  return readJson<SellResult>(await fetch("/api/swap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signedTransaction: toBase64(signed.serialize()), requestId: quote.requestId }),
  }));
}

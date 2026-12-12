import bs58 from "bs58";
import { alertLinkMessage } from "../shared/alertLink";
import { getWalletProvider } from "./wallet";

/** Asks the connected wallet to sign the alert request, then returns the one-time Telegram link. */
export async function requestTelegramLink(wallet: string): Promise<string> {
  const provider = getWalletProvider();
  if (!provider?.signMessage) throw new Error("Open BagCheck in a wallet that supports message signing (Phantom, Solflare).");
  const connected = (provider.publicKey ?? (await provider.connect()).publicKey).toBase58();
  if (connected !== wallet) {
    throw new Error(`Your wallet app is on ${connected.slice(0, 4)}…${connected.slice(-4)}. Switch it to this wallet, then try again.`);
  }

  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const message = alertLinkMessage(wallet, new Date().toISOString(), nonce);
  const { signature } = await provider.signMessage(new TextEncoder().encode(message), "utf8");

  const response = await fetch("/api/alerts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "link", wallet, message, signature: bs58.encode(signature) }),
  });
  const payload = await response.json().catch(() => null) as { url?: string; error?: string } | null;
  if (!response.ok || !payload?.url) throw new Error(payload?.error ?? `Could not create the Telegram link (HTTP ${response.status}).`);
  return payload.url;
}

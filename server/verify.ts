import bs58 from "bs58";
import { ed25519 } from "@noble/curves/ed25519.js";

import { alertLinkMessage } from "../shared/alertLink.js";

const MAX_AGE_MS = 5 * 60_000;

/** Verifies a wallet-signed alert-link message. Throws a user-readable error on failure. */
export function verifyAlertLinkSignature(wallet: string, message: string, signatureBase58: string, now = Date.now()): void {
  const lines = message.split("\n");
  const issuedAt = lines[2]?.replace(/^Issued: /, "") ?? "";
  const nonce = lines[3]?.replace(/^Nonce: /, "") ?? "";
  if (message !== alertLinkMessage(wallet, issuedAt, nonce) || !/^[0-9a-f]{32}$/.test(nonce)) {
    throw new Error("The signed message is not a BagCheck alert request.");
  }
  const issued = Date.parse(issuedAt);
  if (!Number.isFinite(issued) || Math.abs(now - issued) > MAX_AGE_MS) {
    throw new Error("The signature has expired. Please try again.");
  }

  let publicKey: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKey = bs58.decode(wallet);
    signature = bs58.decode(signatureBase58);
  } catch {
    throw new Error("Invalid wallet address or signature encoding.");
  }
  if (publicKey.length !== 32 || signature.length !== 64 ||
    !ed25519.verify(signature, new TextEncoder().encode(message), publicKey)) {
    throw new Error("Wallet signature verification failed.");
  }
}

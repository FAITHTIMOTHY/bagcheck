import bs58 from "bs58";
import { ed25519 } from "@noble/curves/ed25519.js";
import type { SolanaWalletProvider } from "./wallet";

const PROFILE_STORAGE_KEY = "bagcheck:profiles:v1";
const ACTIVE_PROFILE_KEY = "bagcheck:active-profile";
export const MAX_LINKED_WALLETS = 5;

export interface WalletProfile {
  id: string;
  primaryWallet: string;
  activeWallet: string;
  wallets: string[];
  createdAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

function parseProfile(value: unknown): WalletProfile {
  if (!isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.primaryWallet !== "string" ||
    typeof value.activeWallet !== "string" ||
    typeof value.createdAt !== "number" ||
    !isStringArray(value.wallets) ||
    value.wallets.length < 1 ||
    value.wallets.length > MAX_LINKED_WALLETS ||
    !value.wallets.includes(value.primaryWallet) ||
    !value.wallets.includes(value.activeWallet)) {
    throw new Error("Saved wallet profile is invalid. Sign in again to create a fresh local profile.");
  }
  return {
    id: value.id,
    primaryWallet: value.primaryWallet,
    activeWallet: value.activeWallet,
    wallets: value.wallets,
    createdAt: value.createdAt,
  };
}

export function getWalletProfiles(): WalletProfile[] {
  const saved = window.localStorage.getItem(PROFILE_STORAGE_KEY);
  if (!saved) return [];
  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed)) throw new Error("Saved wallet profiles are unreadable.");
  return parsed.map(parseProfile);
}

export function getActiveWalletProfile(): WalletProfile | null {
  const activeId = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
  if (!activeId) return null;
  return getWalletProfiles().find((profile) => profile.id === activeId) ?? null;
}

export function getWalletProfileForAddress(address: string): WalletProfile | null {
  return getWalletProfiles().find((profile) => profile.wallets.includes(address)) ?? null;
}

export function saveWalletProfile(profile: WalletProfile): void {
  const profiles = getWalletProfiles();
  const existingIndex = profiles.findIndex((item) => item.id === profile.id);
  const next = [...profiles];
  if (existingIndex < 0) next.push(profile);
  else next[existingIndex] = profile;
  window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
  window.localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
}

export function signOutWalletProfile(): void {
  window.localStorage.removeItem(ACTIVE_PROFILE_KEY);
}

export async function proveWalletOwnership(
  provider: SolanaWalletProvider,
  address: string,
  action: "create profile" | "link wallet" | "sign in",
  primaryWallet?: string,
): Promise<void> {
  if (!provider.signMessage) {
    throw new Error("This wallet does not support message signing, which is required for a wallet profile.");
  }

  const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = Array.from(nonceBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const message = new TextEncoder().encode([
    "BagCheck wallet sign-in",
    `Action: ${action}`,
    `Wallet: ${address}`,
    `Profile wallet: ${primaryWallet ?? "new profile"}`,
    `Nonce: ${nonce}`,
    `Created: ${new Date().toISOString()}`,
  ].join("\n"));

  const { signature } = await provider.signMessage(message, "utf8");
  let publicKey: Uint8Array;
  try {
    publicKey = bs58.decode(address);
  } catch {
    throw new Error("The connected wallet returned an invalid Solana address.");
  }
  if (publicKey.length !== 32 || signature.length !== 64 ||
    !ed25519.verify(signature, message, publicKey)) {
    throw new Error("Wallet signature verification failed. No profile changes were saved.");
  }
}

export function createWalletProfile(address: string): WalletProfile {
  return {
    id: crypto.randomUUID(),
    primaryWallet: address,
    activeWallet: address,
    wallets: [address],
    createdAt: Date.now(),
  };
}

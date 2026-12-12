interface WalletPublicKey {
  toBase58(): string;
}

export interface SolanaWalletProvider {
  publicKey: WalletPublicKey | null;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: WalletPublicKey }>;
  disconnect(): Promise<void>;
  signMessage?(message: Uint8Array, display?: "utf8"): Promise<{ signature: Uint8Array }>;
  signTransaction?<T>(transaction: T): Promise<T>;
}

declare global {
  interface Window {
    solana?: SolanaWalletProvider;
    phantom?: { solana?: SolanaWalletProvider };
  }
}

export function getWalletProvider(): SolanaWalletProvider | undefined {
  return window.phantom?.solana ?? window.solana;
}

/** Reconnects without a prompt if the user already approved this site; otherwise returns "". */
export async function silentlyConnectedAddress(): Promise<string> {
  const provider = getWalletProvider();
  if (!provider) return "";
  try {
    const { publicKey } = await provider.connect({ onlyIfTrusted: true });
    return publicKey.toBase58();
  } catch {
    return "";
  }
}

/** Phones have no wallet extension: wallets live in their own apps, with a built-in browser. */
export function isMobileDevice(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Reopens the current page inside Phantom's in-app browser, where signing works. */
export function openInPhantom(): void {
  const here = window.location.href;
  window.location.href = `https://phantom.app/ul/browse/${encodeURIComponent(here)}?ref=${encodeURIComponent(window.location.origin)}`;
}

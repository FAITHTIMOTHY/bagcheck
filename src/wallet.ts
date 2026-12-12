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

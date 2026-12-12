import { useEffect, useState } from "react";
import { ChevronDown, LogOut, Plus, Trash2, Wallet, X } from "lucide-react";
import { isSolanaAddress, shortAddress } from "./address";
import Brand from "./Brand";
import Dashboard from "./Dashboard";
import LandingPage from "./LandingPage";
import {
  createWalletProfile,
  getActiveWalletProfile,
  getWalletProfileForAddress,
  MAX_LINKED_WALLETS,
  proveWalletOwnership,
  saveWalletProfile,
  signOutWalletProfile,
  type WalletProfile,
} from "./profile";
import { getWalletProvider, isMobileDevice, openInPhantom, silentlyConnectedAddress } from "./wallet";
import InstallApp from "./InstallApp";

function walletFromUrl(): string {
  const wallet = new URLSearchParams(window.location.search).get("wallet") ?? "";
  return isSolanaAddress(wallet) ? wallet : "";
}

function tokenFromUrl(): string {
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

const errorText = (reason: unknown, fallback: string) => (reason instanceof Error ? reason.message : fallback);

export default function App() {
  const [viewAddress, setViewAddress] = useState(walletFromUrl);
  const [focusToken, setFocusToken] = useState(tokenFromUrl);
  const [profile, setProfile] = useState<WalletProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState("");

  useEffect(() => {
    try {
      setProfile(getActiveWalletProfile());
    } catch (reason) {
      setWalletError(errorText(reason, "Could not read the saved wallet profile."));
    }
    void silentlyConnectedAddress().then(setConnectedAddress);
    const onPop = () => {
      setViewAddress(walletFromUrl());
      setFocusToken(tokenFromUrl());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (address: string) => {
    window.history.pushState({}, "", address ? `/?wallet=${address}` : "/");
    setViewAddress(address);
    setFocusToken("");
    setMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const persist = (next: WalletProfile) => {
    saveWalletProfile(next);
    setProfile(next);
  };

  const connectAddress = async () => {
    const provider = getWalletProvider();
    if (!provider) {
      if (isMobileDevice()) {
        openInPhantom();
        throw new Error("Opening this page in Phantom. Sign in there to get alerts and sell.");
      }
      throw new Error("No Solana wallet found. Install Phantom or Solflare, or open this page in your wallet's browser.");
    }
    const result = await provider.connect();
    setConnectedAddress(result.publicKey.toBase58());
    return { provider, address: result.publicKey.toBase58() };
  };

  const signIn = async () => {
    setWalletError("");
    setBusy(true);
    try {
      const { provider, address } = await connectAddress();
      const existing = getWalletProfileForAddress(address);
      await proveWalletOwnership(provider, address, existing ? "sign in" : "create profile", existing?.primaryWallet);
      const next = existing ? { ...existing, activeWallet: address } : createWalletProfile(address);
      persist(next);
      navigate(address);
    } catch (reason) {
      setWalletError(errorText(reason, "Sign-in was cancelled."));
    } finally {
      setBusy(false);
    }
  };

  const addWallet = async () => {
    if (!profile) return;
    setWalletError("");
    setBusy(true);
    try {
      const { provider, address } = await connectAddress();
      if (profile.wallets.includes(address)) {
        persist({ ...profile, activeWallet: address });
        navigate(address);
        return;
      }
      if (getWalletProfileForAddress(address)) throw new Error("That wallet belongs to another profile on this device. Sign in with it instead.");
      await proveWalletOwnership(provider, address, "link wallet", profile.primaryWallet);
      persist({ ...profile, activeWallet: address, wallets: [...profile.wallets, address] });
      navigate(address);
    } catch (reason) {
      setWalletError(errorText(reason, "Could not link that wallet."));
    } finally {
      setBusy(false);
    }
  };

  const selectWallet = (address: string) => {
    if (!profile) return;
    persist({ ...profile, activeWallet: address });
    navigate(address);
  };

  const removeWallet = (address: string) => {
    if (!profile || address === profile.primaryWallet) return;
    const wallets = profile.wallets.filter((wallet) => wallet !== address);
    persist({ ...profile, wallets, activeWallet: profile.activeWallet === address ? profile.primaryWallet : profile.activeWallet });
  };

  const signOut = () => {
    signOutWalletProfile();
    setProfile(null);
    setMenuOpen(false);
  };

  if (!viewAddress) {
    return (
      <LandingPage
        onScan={navigate}
        onConnect={() => void signIn()}
        connecting={busy}
        error={walletError}
        signedInAddress={profile?.activeWallet ?? ""}
      />
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <Brand />
        {profile ? (
          <div className="menu-wrap">
            <button className="button button-small button-plain" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen} aria-haspopup="dialog">
              <Wallet size={14} /> {shortAddress(profile.activeWallet)} <ChevronDown size={14} />
            </button>
            {menuOpen && (
              <div className="menu" role="dialog" aria-label="Your wallets">
                <div className="menu-heading">
                  <span>Your wallets ({profile.wallets.length} of {MAX_LINKED_WALLETS})</span>
                  <button className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Close"><X size={15} /></button>
                </div>
                {profile.wallets.map((address) => (
                  <div key={address} className={`menu-wallet ${address === viewAddress ? "menu-wallet-active" : ""}`}>
                    <button onClick={() => selectWallet(address)}>
                      <strong>{shortAddress(address)}</strong>
                      <small>{address === profile.primaryWallet ? "Primary" : "Linked"}{address === viewAddress ? ", open now" : ""}</small>
                    </button>
                    {address !== profile.primaryWallet && (
                      <button className="icon-button" onClick={() => removeWallet(address)} aria-label={`Remove ${shortAddress(address)}`}><Trash2 size={14} /></button>
                    )}
                  </div>
                ))}
                <button className="button button-full button-primary" onClick={() => void addWallet()} disabled={busy || profile.wallets.length >= MAX_LINKED_WALLETS}>
                  <Plus size={15} /> {profile.wallets.length >= MAX_LINKED_WALLETS ? "Wallet limit reached" : "Link another wallet"}
                </button>
                <p className="menu-hint">Switch accounts in your wallet app first, then link it here. Each link asks for a signature, never a transaction.</p>
                <button className="button button-full button-plain" onClick={signOut}><LogOut size={14} /> Sign out</button>
              </div>
            )}
          </div>
        ) : (
          <button className="button button-small button-plain" onClick={() => void signIn()} disabled={busy}>
            <Wallet size={14} /> {busy ? "Check wallet…" : "Sign in"}
          </button>
        )}
      </header>

      {walletError && <div className="page-banner banner banner-error" role="alert">{walletError}</div>}

      <Dashboard
        address={viewAddress}
        owned={Boolean(profile?.wallets.includes(viewAddress))}
        canSell={Boolean(profile?.wallets.includes(viewAddress)) || connectedAddress === viewAddress}
        onSignIn={() => void signIn()}
        signingIn={busy}
        focusToken={focusToken}
      />

      <footer className="footer">
        <span>Market data from <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>. Swaps by Jupiter.</span>
        <button className="link-button" onClick={() => navigate("")}>Scan another wallet</button>
        <InstallApp />
      </footer>
    </div>
  );
}

export const ALERT_LINK_TITLE = "BagCheck: send risk alerts for this wallet to Telegram";

/** The exact text a wallet signs to link Telegram alerts. The server rebuilds it and compares. */
export function alertLinkMessage(wallet: string, issuedAt: string, nonce: string): string {
  return [ALERT_LINK_TITLE, `Wallet: ${wallet}`, `Issued: ${issuedAt}`, `Nonce: ${nonce}`, "This signature cannot move funds."].join("\n");
}

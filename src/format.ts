export function usd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact && Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 2,
  }).format(value);
}

/** Prices of long-tail tokens can be tiny; keep significant digits instead of cents. */
export function price(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1) return usd(value);
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4, maximumFractionDigits: 20 })}`;
}

export function percent(value: number | null | undefined, signed = true): string {
  if (value === null || value === undefined) return "—";
  return `${signed && value > 0 ? "+" : ""}${value.toFixed(Math.abs(value) < 10 ? 2 : 1)}%`;
}

export function tokenAmount(value: string, decimals: number): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  if (amount >= 1_000_000) return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(amount);
  return amount.toLocaleString("en-US", { maximumFractionDigits: Math.min(amount < 1 ? 6 : 4, decimals) });
}

export function timeOfDay(date: Date): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

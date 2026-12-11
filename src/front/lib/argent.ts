/** A short money label: millions and thousands, or the plain amount. */
export function money(value: number | null | undefined, currency?: string | null): string | null {
  if (!Number.isFinite(value) || (value as number) <= 0) return null;
  const amount = value as number;
  const symbol = currency === 'GBP' ? '£' : currency === 'USD' ? '$' : '€';
  if (amount >= 1_000_000)
    return `${(amount / 1_000_000).toFixed(1).replace('.', ',')} M${symbol}`;
  if (amount >= 1000) return `${Math.round(amount / 1000)} k${symbol}`;
  return `${Math.round(amount)} ${symbol}`;
}

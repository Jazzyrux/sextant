/**
 * Real footprint versus the reference series, as a map layer.
 *
 * The comparison itself belongs to `/api/intel/reference`; this file decides how
 * an index (1 = exactly the weight its population predicts) reads on the globe.
 */

export const MARKET_REFERENCE_LAYER_ID = 'market-reference';

export const MARKET_REFERENCE_COLORS = Object.freeze({
  over: '#ffb14e',
  under: '#7fe3ff',
  aligned: '#9ca6b0',
});

/** Amber where the book is heavier than the reference, cyan where lighter. */
export function deviationColor(index) {
  // `Number(null)` is 0, which would read as "under-represented": a missing
  // index must stay neutral instead.
  if (index === null || index === undefined)
    return MARKET_REFERENCE_COLORS.aligned;
  const value = Number(index);
  if (!Number.isFinite(value)) return MARKET_REFERENCE_COLORS.aligned;
  if (value >= 1.2) return MARKET_REFERENCE_COLORS.over;
  if (value <= 0.8) return MARKET_REFERENCE_COLORS.under;
  return MARKET_REFERENCE_COLORS.aligned;
}

/** A bigger point means a bigger surprise, in either direction. */
export function deviationSize(index) {
  if (index === null || index === undefined) return 7;
  const value = Number(index);
  if (!Number.isFinite(value) || value <= 0) return 7;
  const magnitude = Math.abs(Math.log(value));
  return Math.max(7, Math.min(19, Math.round(7 + magnitude * 8)));
}

export function deviationLabel(row) {
  const points = Number(row?.points);
  const index = Number(row?.index);
  if (!Number.isFinite(points) || !Number.isFinite(index)) return '';
  const sign = points > 0 ? '+' : '';
  return `${sign}${points.toFixed(1)} pts · ×${index.toFixed(2)}`;
}

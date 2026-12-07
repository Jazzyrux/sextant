/**
 * Presentation constants for the Business Intelligence layer.
 *
 * The sector ids mirror `server/agents/sectors.js`. They are duplicated here
 * because the browser bundle must not import the agent server modules (source
 * boundaries are checked by `check:boundaries`); the tests pin the two lists to
 * the same ids so a new sector cannot silently render as "autre".
 */

export const BUSINESSES_LAYER_ID = 'business-intel';

export const BUSINESS_SECTOR_COLORS = Object.freeze({
  food: '#f0a63c',
  hospitality: '#ff7a6b',
  retail: '#7fe3ff',
  wholesale: '#6fd3a8',
  services: '#b8a4ff',
  industry: '#ffd166',
  tech: '#69b7ff',
  health: '#8fe388',
  beauty: '#ff9ecb',
  construction: '#c9a227',
  logistics: '#9ad0ec',
  finance: '#a3d9a5',
  education: '#c4b5fd',
  culture: '#f4a4c0',
  agriculture: '#a7c957',
  energy: '#ffc46b',
  realestate: '#d6c7a1',
  automotive: '#8ab6d6',
  media: '#d0a2f7',
  public: '#9ca6b0',
  other: '#9ca6b0',
});

export const BUSINESS_SECTOR_IDS = Object.freeze(
  Object.keys(BUSINESS_SECTOR_COLORS),
);

export function businessSectorColor(sector) {
  return BUSINESS_SECTOR_COLORS[sector] || BUSINESS_SECTOR_COLORS.other;
}

/** A point's pixel size: completeness first, then staff as a magnitude hint. */
export function businessPixelSize(company) {
  const completeness = Number(company?.completeness);
  const employees = Number(company?.employees);
  let size = Number.isFinite(completeness) ? 7 + completeness / 12 : 8;
  if (Number.isFinite(employees) && employees > 0)
    size += Math.min(7, Math.log10(employees + 1) * 3);
  return Math.max(6, Math.min(20, Math.round(size)));
}

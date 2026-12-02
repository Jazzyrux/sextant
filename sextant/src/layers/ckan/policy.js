/**
 * CKAN layer presentation constants.
 *
 * The layer draws points the CKAN silo already georeferenced; it computes no
 * coordinate and fills no missing value. Colours key off the portal, so two
 * rows from the same catalogue read as the same family even when their
 * datasets differ.
 */

export const CKAN_LAYER_ID = 'ckan';

export const CKAN_COLORS = Object.freeze([
  '#7fe3ff',
  '#ffd166',
  '#8fe388',
  '#ff9ecb',
  '#b8a4ff',
  '#f0a63c',
]);

export function ckanColor(point) {
  const key = String(point?.portal || point?.dataset || 'ckan');
  let hash = 0;
  for (let index = 0; index < key.length; index += 1)
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  return CKAN_COLORS[hash % CKAN_COLORS.length];
}

/** Every point is one row; size is a fixed, readable dot, not a made-up weight. */
export function ckanPixelSize() {
  return 7;
}

export function ckanLabel(point) {
  const label = String(point?.label || '').trim();
  if (label) return label.slice(0, 60);
  const dataset = String(point?.dataset || '').trim();
  if (dataset) return dataset.slice(0, 60);
  return String(point?.portal || 'CKAN').slice(0, 60);
}

/** The point's own label, then its dataset, then its portal: never a number. */
export function ckanTitle(point) {
  const parts = [point?.label, point?.dataset, point?.portal]
    .map((value) =>
      value === null || value === undefined ? '' : String(value).trim(),
    )
    .filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 160) : 'CKAN';
}

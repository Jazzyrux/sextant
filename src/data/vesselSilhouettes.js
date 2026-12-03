/**
 * @module vesselSilhouettes
 * @description Top-down AIS vessel glyphs. A vessel is a hull with a bow, a
 * stern and a superstructure, not a generic arrow: each AIS family gets its
 * own silhouette while keeping the existing heading convention (bow points
 * north, so Cesium billboard rotation maps directly to the vessel course).
 *
 * The module is browser- and Node-safe: it returns plain SVG and a data URL,
 * leaving tinting and the per-layer cache to the rendering layer.
 */

import { normalizeVesselType } from './vesselTypes.js';

export const VESSEL_SILHOUETTE_KINDS = Object.freeze([
  'cargo',
  'tanker',
  'passenger',
  'fishing',
  'tug',
  'pleasure',
  'military',
  'other',
]);

/**
 * Resolve an AIS type (numeric code or normalized label) to the silhouette
 * family it should use. The order mirrors vesselLabels.TYPE_STYLES: military
 * and pleasure are checked before the broad service family so a patrol boat
 * or a sailing yacht never becomes a tug.
 * @param {string|number} type Raw AIS ship type.
 * @returns {string} One of VESSEL_SILHOUETTE_KINDS.
 */
export function vesselSilhouetteKind(type) {
  const text = normalizeVesselType(type).toUpperCase();
  if (/MILITARY|LAW ENFORCE|PATROL|NAVY/.test(text)) return 'military';
  if (/SAILING|PLEASURE|YACHT/.test(text)) return 'pleasure';
  if (/TANKER|CHEMICAL|LNG|LPG|OIL/.test(text)) return 'tanker';
  if (/CARGO|CONTAINER|BULK|CARRIER|FREIGHT/.test(text)) return 'cargo';
  if (/PASSENGER|FERRY|CRUISE|HIGH-SPEED/.test(text)) return 'passenger';
  if (/FISHING|TRAWLER/.test(text)) return 'fishing';
  if (
    /TUG|TOW|PILOT|SUPPLY|SERVICE|PORT TENDER|SAR|DREDGER|DIVE OPS|ANTI-POLLUTION|MEDICAL/.test(
      text,
    )
  )
    return 'tug';
  return 'other';
}

/** Shared 32×32 frame; every shape points north (bow at the top). */
function frame(inner, color, selected) {
  const stroke = selected ? 'rgba(6,26,32,0.95)' : 'rgba(4,18,24,0.9)';
  const strokeWidth = selected ? 1.1 : 0.7;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="${color}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round">${inner}</g></svg>`;
}

/** Dark deck fittings, windows and hatches. */
const deck = (inner) => `<g fill="rgba(0,0,0,0.34)" stroke="none">${inner}</g>`;
/** Lit deck surfaces and superstructure highlights. */
const lit = (inner) =>
  `<g fill="rgba(255,255,255,0.3)" stroke="none">${inner}</g>`;

function cargo() {
  return [
    '<path d="M16 2.2 23 6.5 24 25.5 20.5 29.5H11.5L8 25.5 9 6.5Z"/>',
    deck(
      '<rect x="10.1" y="7.4" width="3.1" height="3" rx="0.45"/><rect x="14.45" y="7.4" width="3.1" height="3" rx="0.45"/><rect x="18.8" y="7.4" width="3.1" height="3" rx="0.45"/><rect x="10.1" y="11.4" width="3.1" height="3" rx="0.45"/><rect x="14.45" y="11.4" width="3.1" height="3" rx="0.45"/><rect x="18.8" y="11.4" width="3.1" height="3" rx="0.45"/><rect x="10.1" y="15.4" width="3.1" height="3" rx="0.45"/><rect x="14.45" y="15.4" width="3.1" height="3" rx="0.45"/><rect x="18.8" y="15.4" width="3.1" height="3" rx="0.45"/>',
    ),
    lit(
      '<rect x="11" y="21.9" width="10" height="3.4" rx="0.9"/><rect x="14.9" y="19.5" width="2.2" height="2.4" rx="0.3"/>',
    ),
    deck(
      '<path d="M10.6 26.7H21.4" stroke="rgba(0,0,0,0.34)" stroke-width="0.8"/>',
    ),
  ].join('');
}

function tanker() {
  return [
    '<path d="M16 2C18.4 2.8 21.2 4.7 22.4 7L23 25 19.5 29.5H12.5L9 25 9.6 7C10.8 4.7 13.6 2.8 16 2Z"/>',
    deck(
      '<path d="M11.8 9.2H20.2M11.8 12H20.2M11.8 14.8H20.2M11.8 17.6H20.2" stroke="rgba(0,0,0,0.34)" stroke-width="0.85"/><circle cx="13.1" cy="9.2" r="0.75"/><circle cx="18.9" cy="9.2" r="0.75"/><circle cx="13.1" cy="14.8" r="0.75"/><circle cx="18.9" cy="14.8" r="0.75"/>',
    ),
    lit(
      '<rect x="12.1" y="20.4" width="7.8" height="3.6" rx="0.8"/><rect x="15.1" y="18.2" width="1.8" height="2.2" rx="0.3"/>',
    ),
    deck(
      '<circle cx="16" cy="5.7" r="0.72"/><path d="M16 4.9V6.5" stroke="rgba(0,0,0,0.34)" stroke-width="0.7"/>',
    ),
  ].join('');
}

function passenger() {
  return [
    '<path d="M16 2 22.6 6.2 23.5 26 20 30H12L8.5 26 9.4 6.2Z"/>',
    lit(
      '<rect x="10" y="8.4" width="12" height="5.4" rx="1.5"/><rect x="10.4" y="15" width="11.2" height="6.2" rx="1.5"/>',
    ),
    deck(
      '<circle cx="11.8" cy="10.2" r="0.55"/><circle cx="14.1" cy="10.2" r="0.55"/><circle cx="16.4" cy="10.2" r="0.55"/><circle cx="18.7" cy="10.2" r="0.55"/><circle cx="21" cy="10.2" r="0.55"/><circle cx="11.8" cy="12.1" r="0.55"/><circle cx="14.1" cy="12.1" r="0.55"/><circle cx="16.4" cy="12.1" r="0.55"/><circle cx="18.7" cy="12.1" r="0.55"/><circle cx="21" cy="12.1" r="0.55"/><rect x="12.2" y="22.2" width="7.6" height="3.2" rx="0.7"/><path d="M12.8 23H19.2" stroke="rgba(0,0,0,0.34)" stroke-width="0.7"/>',
    ),
    lit(
      '<rect x="14.1" y="16.8" width="1.6" height="3.5" rx="0.4"/><rect x="16.3" y="16.8" width="1.6" height="3.5" rx="0.4"/>',
    ),
    deck(
      '<rect x="14.3" y="17.1" width="1.2" height="1.1" rx="0.2"/><rect x="16.5" y="17.1" width="1.2" height="1.1" rx="0.2"/>',
    ),
  ].join('');
}

function fishing() {
  return [
    '<path d="M16 3 21.7 7.5 22.6 24 19 29.5H13L9.4 24 10.3 7.5Z"/>',
    lit(
      '<rect x="11.4" y="8.2" width="9.2" height="4.2" rx="1.1"/><rect x="15" y="6.6" width="2" height="1.8" rx="0.3"/>',
    ),
    deck(
      '<rect x="12.6" y="9.2" width="1.6" height="1.4" rx="0.25"/><rect x="15" y="9.2" width="1.6" height="1.4" rx="0.25"/><rect x="17.4" y="9.2" width="1.6" height="1.4" rx="0.25"/><path d="M16 13.2V21M16 17 21 21M16 17 11 21" stroke="rgba(0,0,0,0.34)" stroke-width="0.75"/><circle cx="11" cy="21" r="1.1"/><circle cx="21" cy="21" r="1.1"/>',
    ),
    deck(
      '<path d="M11 25.4H21" stroke="rgba(0,0,0,0.34)" stroke-width="0.8"/><rect x="13" y="23.3" width="6" height="1.8" rx="0.4"/>',
    ),
  ].join('');
}

function tug() {
  return [
    '<path d="M16 3.4 21.6 7 23.6 21 20.4 28H11.6L8.4 21 10.4 7Z"/>',
    lit(
      '<rect x="11.8" y="10.4" width="8.4" height="6.4" rx="1.3"/><rect x="15.2" y="8.6" width="1.6" height="2.2" rx="0.35"/>',
    ),
    deck(
      '<rect x="13" y="11.6" width="5.8" height="1.4" rx="0.3"/><rect x="13" y="13.7" width="5.8" height="1.4" rx="0.3"/><circle cx="15.1" cy="8.9" r="0.55"/><circle cx="16.9" cy="8.9" r="0.55"/><path d="M11.5 20.4H20.5" stroke="rgba(0,0,0,0.34)" stroke-width="0.75"/>',
    ),
    lit('<rect x="13.2" y="22.6" width="5.6" height="2.2" rx="0.5"/>'),
    deck(
      '<circle cx="10.1" cy="17.4" r="1.05"/><circle cx="10.1" cy="20.4" r="1.05"/><circle cx="21.9" cy="17.4" r="1.05"/><circle cx="21.9" cy="20.4" r="1.05"/>',
    ),
  ].join('');
}

function pleasure(type) {
  const sailing = /SAILING|YACHT/i.test(normalizeVesselType(type));
  return [
    '<path d="M16 2 20.6 7.1 20 24 16 30 12 24 11.4 7.1Z"/>',
    lit('<rect x="13.2" y="12.4" width="5.6" height="4.6" rx="1"/>'),
    deck('<rect x="14.2" y="13.5" width="3.6" height="2.4" rx="0.45"/>'),
    sailing
      ? deck(
          '<path d="M16 7.2V20.5M16 13.2 21.2 18.8M16 13.2 10.8 18.8" stroke="rgba(0,0,0,0.34)" stroke-width="0.85"/><circle cx="16" cy="7.2" r="0.65"/>',
        )
      : lit('<rect x="14.8" y="9.6" width="2.4" height="1.1" rx="0.35"/>'),
    deck(
      '<path d="M13.1 19.5H18.9" stroke="rgba(0,0,0,0.34)" stroke-width="0.7"/>',
    ),
  ].join('');
}

function military() {
  return [
    '<path d="M16 2 21.2 6 22.6 23 19 29H13L9.4 23 10.8 6Z"/>',
    deck(
      '<path d="M12.6 8.4 19.4 8.4 20.2 18.6 16 22 11.8 18.6Z" fill="rgba(0,0,0,0.18)"/><path d="M13.6 11H18.4M13.6 13.2H18.4M13.6 15.4H18.4" stroke="rgba(0,0,0,0.34)" stroke-width="0.7"/>',
    ),
    lit(
      '<circle cx="16" cy="6.6" r="2.2"/><rect x="14.9" y="24" width="2.2" height="2.4" rx="0.4"/>',
    ),
    deck(
      '<circle cx="16" cy="6.6" r="1.1"/><path d="M16 5.5V7.7M14.9 6.6H17.1" stroke="rgba(0,0,0,0.34)" stroke-width="0.55"/>',
    ),
    deck(
      '<rect x="13.1" y="19.4" width="1.2" height="1.2" rx="0.2"/><rect x="15.1" y="19.4" width="1.2" height="1.2" rx="0.2"/><rect x="17.1" y="19.4" width="1.2" height="1.2" rx="0.2"/>',
    ),
  ].join('');
}

function other() {
  return [
    '<path d="M16 2.5 22 7 22.6 25 19.4 29H12.6L9.4 25 10 7Z"/>',
    lit(
      '<rect x="11.2" y="10" width="9.6" height="4.2" rx="1"/><rect x="13" y="16.2" width="6" height="5.2" rx="0.9"/>',
    ),
    deck(
      '<rect x="12.5" y="11.2" width="2" height="1.6" rx="0.25"/><rect x="15" y="11.2" width="2" height="1.6" rx="0.25"/><rect x="17.5" y="11.2" width="2" height="1.6" rx="0.25"/><path d="M16 16.4V21.4" stroke="rgba(0,0,0,0.34)" stroke-width="0.7"/>',
    ),
    deck(
      '<path d="M11.2 24H20.8" stroke="rgba(0,0,0,0.34)" stroke-width="0.75"/>',
    ),
  ].join('');
}

const SHAPES = Object.freeze({
  cargo,
  tanker,
  passenger,
  fishing,
  tug,
  pleasure,
  military,
  other,
});

/**
 * Build the SVG markup for a vessel's AIS family.
 * @param {string|number} type Raw AIS type.
 * @param {{color?: string, selected?: boolean}} [options]
 * @returns {string} A 32×32 SVG document, bow pointing north.
 */
export function vesselSilhouetteSvg(
  type,
  { color = '#39d5ff', selected = false } = {},
) {
  const kind = vesselSilhouetteKind(type);
  return frame(SHAPES[kind](type), color, selected);
}

/**
 * Cached-by-caller data URL for a Cesium billboard image. The caller owns the
 * cache so each layer instance and each selected/normal variant stays isolated.
 * @param {string|number} type Raw AIS type.
 * @param {{color?: string, selected?: boolean}} [options]
 * @returns {string}
 */
export function vesselSilhouetteDataUrl(type, options = {}) {
  const svg = vesselSilhouetteSvg(type, options);
  const encoded =
    typeof btoa === 'function'
      ? btoa(svg)
      : Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${encoded}`;
}

/**
 * @module worldOverlayTokens
 * @description Visual constants shared by the world-overlay host, painters,
 * and source presentation bridges. Keep source selection and data semantics in
 * their owning modules; this file is the single home for cross-source canvas
 * presentation values.
 */

// Map cards use the same system type as the DOM chrome. Arabic and Hebrew fall
// through to the bundled Noto faces; the system sans keeps Latin, Greek and
// Cyrillic consistent with the rest of the interface.
const UI_FONT =
  'system-ui, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, "Noto Sans Arabic", "Noto Sans Hebrew", sans-serif';
const uiFont = (weight, size) => `${weight} ${size}px ${UI_FONT}`;

/**
 * Shared visual tokens used by every world-overlay source.
 *
 * Cards are light frosted plates, not dark sensor boxes: dark ink on a
 * translucent white material stays legible over both sunlit imagery and night
 * terrain, and the restrained system-blue accent matches the Apple chrome. The
 * plate alpha is the legibility reference the tracked card and every ambient
 * backing are derived from.
 */
export const WORLD_OVERLAY_STYLE = Object.freeze({
  background: 'rgba(255, 255, 255, 0.88)',
  selectedBackground: 'rgba(255, 255, 255, 0.97)',
  border: 'rgba(60, 60, 67, 0.18)',
  selectedBorder: 'rgba(0, 113, 227, 0.82)',
  title: '#1d1d1f',
  detail: 'rgba(60, 60, 67, 0.78)',
  leader: 'rgba(60, 60, 67, 0.38)',
  accent: '#0071e3',
  fontLabel: uiFont(500, 10),
  fontTrack: uiFont(600, 10),
  fontTitle: uiFont(600, 12),
  fontDetail: uiFont(500, 10.5),
  fontSelected: uiFont(600, 13),
  fontTrackedTitle: uiFont(600, 13),
  fontTrackedDetail: uiFont(500, 11),
  radius: 10,
  anchorDotRadius: 3.4,
  anchorDotStrokeWidth: 1.5,
  anchorDotStroke: 'rgba(255, 255, 255, 0.95)',
  leaderWidth: 1.1,
});

/** CCTV's field-tested thumbnail-card overrides on top of shared card chrome. */
export const CCTV_THUMBNAIL_STYLE = Object.freeze({
  padding: 4,
  titleHeight: 13,
  titleChars: 15,
  background: WORLD_OVERLAY_STYLE.background,
  titleColor: WORLD_OVERLAY_STYLE.title,
  titleFont: uiFont(600, 10),
  accent: WORLD_OVERLAY_STYLE.accent,
  leader: WORLD_OVERLAY_STYLE.leader,
  rule: 'rgba(0, 113, 227, 0.9)',
  ruleHeight: 2,
  radius: 10,
});

/** Detection fonts and compositor glow, aligned with the system chrome. */
export const DETECTION_STYLE = Object.freeze({
  font: uiFont(400, 10),
  microFont: uiFont(400, 9),
  // The DOM chrome has no neon halo; detection keeps a 0px shadow so the canvas
  // surface stays crisp instead of glowing like a sensor CRT.
  glowPx: 0,
});

/**
 * Alpha of the tracked readout card's backing plate — the legibility reference
 * every other backing is measured against. Derived from
 * `WORLD_OVERLAY_STYLE.background` and asserted against it in unit tests, so a
 * future retune of the card cannot silently desynchronize the ambient family.
 */
export const CARD_PLATE_ALPHA = 0.88;

/**
 * Ambient detection callouts carry a LIGHTER member of the card's backing
 * family: enough plate to hold small text against sunlit imagery, not so much
 * that a field of them reads as a wall of boxes. `calloutPlate` sits at roughly
 * two-thirds of `CARD_PLATE_ALPHA`; `calloutPlateSpace` is slightly stronger for
 * space-tier (satellite) contacts, which sit over the high-albedo lit Earth disc
 * more often than aircraft do.
 *
 * These are LIGHT plates painted with NORMAL blending. Dark ink stays readable
 * over the frosted white material in every backdrop, while the plate itself
 * still separates the callout from busy imagery. That is the same mechanism the
 * tracked card uses — see `PLATE_ALPHA_BAND` in the tests.
 */
export const DETECTION_PLATE_BAND = Object.freeze({ min: 0.6, max: 0.72 });

/**
 * What survives of a callout plate when SKY, not ground, is behind the label.
 *
 * The plate exists to hold small text against sunlit imagery. Against the
 * horizon it has no job to do — there is nothing bright and busy to separate
 * the text from — and at full strength it reads as a row of white boxes pasted
 * on an empty sky. So the plate is SCALED here rather than replaced: every theme
 * keeps its own hue and relative weight, and the sky case lands at a whisper
 * while still catching a bright cloud.
 */
export const SKY_PLATE_SCALE = 0.18;

/**
 * Sensor-style palettes for the host-owned detection paint lane.
 *
 * `labelBg` is the SCANLINE wash colour and stays on the screen-blended sensor
 * surface. `calloutPlate`/`calloutPlateSpace` are the callout backings and are
 * painted on the shared normal-blend canvas; they are deliberately separate
 * tokens so retuning label legibility can never shift the scanline wash.
 *
 * Line, glow and tier colours keep each sensor mode's functional signal (the
 * post-FX chain consumes them). The plates and labels are Apple-light so the
 * callout itself never reads as dark sci-fi chrome.
 */
export const DETECTION_THEME_MAP = Object.freeze({
  retro: {
    line: 'rgba(255, 176, 56, 0.9)',
    label: 'rgba(29, 29, 31, 0.96)',
    labelBg: 'rgba(255, 240, 220, 0.18)',
    calloutPlate: 'rgba(255, 250, 242, 0.56)',
    calloutPlateSpace: 'rgba(255, 252, 247, 0.62)',
    glow: 'rgba(255, 176, 56, 0.26)',
    dim: 'rgba(121, 82, 25, 0.8)',
    cardBorder: 'rgba(60, 60, 67, 0.16)',
    blend: 'screen',
    filter: 'contrast(1.04) saturate(1.02)',
    scanline: 0.05,
    tiers: {
      civil: '#ffd27a',
      military: '#ff8a3c',
      sea: '#ffc06a',
      space: '#ffe0a0',
      vehicle: '#d0a060',
      veh_jam: '#ff3b30',
      veh_slow: '#ffb300',
      veh_free: '#00ff66',
      veh_nodata: '#c9c9c9',
      transit_bus: '#5EF08A',
      transit_tram: '#FFC24A',
      transit_subway: '#FF4538',
      transit_rail: '#D9A6FF',
      transit_ferry: '#5FD6FF',
      transit_unknown: '#D8DDE5',
    },
  },
  surveillance: {
    line: 'rgba(120, 255, 130, 0.9)',
    label: 'rgba(29, 29, 31, 0.96)',
    labelBg: 'rgba(232, 255, 235, 0.16)',
    calloutPlate: 'rgba(248, 255, 248, 0.56)',
    calloutPlateSpace: 'rgba(250, 255, 250, 0.62)',
    glow: 'rgba(120, 255, 120, 0.24)',
    dim: 'rgba(36, 101, 46, 0.8)',
    cardBorder: 'rgba(60, 60, 67, 0.16)',
    blend: 'screen',
    filter: 'contrast(1.06) saturate(1.03)',
    scanline: 0.05,
    tiers: {
      civil: '#8fe89a',
      military: '#ff5a47',
      sea: '#a6f0c0',
      space: '#9fe8ff',
      vehicle: '#ffc24a',
      veh_jam: '#ff4538',
      veh_slow: '#ffc24a',
      veh_free: '#45d8ff',
      veh_nodata: '#dcdcdc',
      transit_bus: '#5EF08A',
      transit_tram: '#FFC24A',
      transit_subway: '#FF4538',
      transit_rail: '#D9A6FF',
      transit_ferry: '#5FD6FF',
      transit_unknown: '#D8DDE5',
    },
  },
  thermal: {
    line: 'rgba(255, 224, 170, 0.95)',
    label: 'rgba(29, 29, 31, 0.96)',
    labelBg: 'rgba(255, 245, 235, 0.16)',
    calloutPlate: 'rgba(255, 252, 249, 0.56)',
    calloutPlateSpace: 'rgba(255, 253, 250, 0.62)',
    glow: 'rgba(255, 224, 170, 0.24)',
    dim: 'rgba(111, 82, 55, 0.8)',
    cardBorder: 'rgba(60, 60, 67, 0.16)',
    blend: 'screen',
    filter: 'contrast(1.04) saturate(1.02)',
    scanline: 0.035,
    tiers: {
      civil: '#ffffff',
      military: '#ff7a5c',
      sea: '#ffd0b0',
      space: '#d0e0ff',
      vehicle: '#ffcf9f',
      veh_jam: '#ff4538',
      veh_slow: '#ffc24a',
      veh_free: '#2ecc71',
      veh_nodata: '#d8d8d8',
      transit_bus: '#5EF08A',
      transit_tram: '#FFC24A',
      transit_subway: '#FF4538',
      transit_rail: '#D9A6FF',
      transit_ferry: '#5FD6FF',
      transit_unknown: '#D8DDE5',
    },
  },
  _default: {
    line: 'rgba(0, 113, 227, 0.9)',
    label: 'rgba(29, 29, 31, 0.96)',
    labelBg: 'rgba(235, 244, 255, 0.18)',
    calloutPlate: 'rgba(255, 255, 255, 0.56)',
    calloutPlateSpace: 'rgba(255, 255, 255, 0.62)',
    glow: 'rgba(0, 113, 227, 0.2)',
    dim: 'rgba(60, 60, 67, 0.72)',
    cardBorder: 'rgba(60, 60, 67, 0.16)',
    blend: 'screen',
    filter: 'contrast(1.03) saturate(1.02)',
    scanline: 0.035,
    tiers: {
      civil: '#0071e3',
      military: '#ff9f0a',
      sea: '#30b0c7',
      space: '#af52de',
      vehicle: '#8e8e93',
      veh_jam: '#ff3b30',
      veh_slow: '#ff9f0a',
      veh_free: '#34c759',
      veh_nodata: '#8e8e93',
      transit_bus: '#5EF08A',
      transit_tram: '#FFC24A',
      transit_subway: '#FF4538',
      transit_rail: '#D9A6FF',
      transit_ferry: '#5FD6FF',
      transit_unknown: '#D8DDE5',
    },
  },
});

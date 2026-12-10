import { followsClock } from '../aircraft/policy.js';

export {
  GROUND_SCALE,
  PLANE_MODEL_URL,
  MODEL_MIN_PX,
  TRACKED_MODEL_MIN_PX,
  TRACKED_MODEL_MAX_PX,
  MODEL_SCALE,
  COCKPIT_MODEL_MAX,
  MODEL_HEADING_OFFSET_DEG,
  MODEL_COLOR_BLEND_AMOUNT,
  COCKPIT_CONTACT_SIZE_PX,
  TRACKED_BILLBOARD_SCALE_BY_DISTANCE,
  TRAIL_MAX_POINTS,
  LANDED_SPEED_MAX_MPS,
  FLEET_DR_INTERVAL_MS,
  ROTATION_REFRESH_MS,
  COURSE_MAX_DPS,
  COURSE_SLEW_DT_MAX_SEC,
  DR_CORRECTION_MS,
  TRACKED_MODEL_MAX_LOAD_FAILS,
  TRACKED_MODEL_RETRY_BACKOFF_MS,
  IR_RELOAD_BATCH,
  STALE_ALPHA,
  followsClock,
} from '../aircraft/policy.js';

import * as Cesium from 'cesium';
import { EMERGENCY_TINT_CSS } from '../../data/aircraftEmergency.js';

/**
 * @module militaryFlights
 * @description Real-time military flight tracking layer powered by the adsb.lol API.
 *
 * Renders aircraft as amber chevron billboards in a single BillboardCollection
 * for GPU-efficient batch drawing. Supports click-to-track: selecting an aircraft
 * spawns an Entity the camera follows, whose position is driven by a
 * dead-reckoning CallbackProperty. The whole fleet renders at
 * now - RENDER_DELAY_SEC so positions interpolate BETWEEN two known fixes
 * instead of extrapolating ahead and snapping back when the next poll lands.
 *
 * Billboard orientation uses alignedAxis set to the WGS84 surface normal at each
 * position so that the rotation angle (heading/track) operates in the local tangent
 * plane where 0 deg = north; near nadir the icons switch to screen-aligned
 * rotation (camera.heading - track) with hysteresis.
 */

/** @constant {number} Milliseconds to wait before retrying after a transient error */

/** @constant {number} Max position samples retained per aircraft for dead reckoning */

/** @constant {number} Base billboard display scale */

export const BILLBOARD_SCALE = 0.7;

/** @constant {Cesium.Color} Default amber tint for untracked military billboards */

export const MIL_ICON_COLOR = Cesium.Color.fromCssColorString('#FFB800');

/** @constant {Cesium.Color} Lighter amber tint applied to the actively tracked aircraft */

export const TRACKED_ICON_COLOR = Cesium.Color.fromCssColorString('#FFD166');

/** @constant {Cesium.Color} Red tint for aircraft broadcasting an emergency (mirror of flights) */

export const EMERGENCY_ICON_COLOR =
  Cesium.Color.fromCssColorString(EMERGENCY_TINT_CSS);

// --- 3D model rendering (mirrors flights.js) -----------------------------------------
// When enabled, military aircraft render as 3D glTF jet models once the camera is below
// MODEL_ALT_CEIL_M (zoomed in); higher up they stay flat billboards. Eligibility is
// FRUSTUM-based (on-screen), and the slots go to either the nearest planes ('proximity')
// or every in-view plane ('all'), each backed by a hard cap so a draw-call explosion
// can't tank the frame (no instancing yet). Distinct asset + amber tint set this layer
// apart from the commercial flights layer.

export const JET_MODEL_URL = '/models/jet.glb';

export const MODEL_ALT_CEIL_M = 800000;
// owner-selected close-range tracked-target feel

export const MODEL_NATIVE_RADIUS_M = 29.83;

// Per-mode caps + radii — mirror of flights.js. Modes differ by RADIUS (not just cap) so Proximity
// and All aren't identical when few planes are in range; on-screen planes win the cap (see flights.js).

export const MODEL_MAX = 150;
// 'proximity' cap

export const MODEL_MAX_ALL = 350;
// 'all' cap

export const MODEL_PROX_ADD_M = 150000;
// proximity: model NEW planes within 150 km

export const MODEL_PROX_KEEP_M = 185000;
// max concurrent GLBs in cockpit (never raises the map cap)

export const MODEL_ALL_ADD_M = 400000;
// all: model NEW planes within 400 km (~to the horizon)

export const MODEL_ALL_KEEP_M = 450000;

export const PLANE_MODEL_SCALE = 1;

export const PLANE_NATIVE_RADIUS_M = 34.41;

export const PLANE_BELLY_OFFSET_NATIVE = 6.719;

// Grounded-model belly offset: jet.glb's centred origin sits 5.631 native units (= meters — this
// asset is real-world scale) ABOVE its lowest vertex (glTF Y-up scene AABB with node
// transforms applied — same reader as modelScale.test.mjs, measured 2026-07-03).
// × MODEL_SCALE(1) × class multiplier ≈ 4.4–8.6 m of lift, so a ground-snapped model
// rests its lowest geometry (gear/belly) ON the sampled tile skin instead of sinking to
// the fuselage-centerline origin. Locked against the GLB by modelScale.test.mjs.

export const MODEL_BELLY_OFFSET_NATIVE = 5.631;

/** Amber fade target for the tracked billboard once the model takes over (mirrors flights.js CYAN_TRANSPARENT). */

export const AMBER_TRANSPARENT = MIL_ICON_COLOR.withAlpha(0);

// ---------------------------------------------------------------------------
// Track-history trail state (PRD WS-F F2/F4): a fading polyline behind the
// tracked aircraft. The accumulation array is intentionally SEPARATE from
// _positionHistory (capped at POSITION_HISTORY_LIMIT=5 for dead reckoning)
// so the visible trail can grow to TRAIL_MAX_POINTS fixes.
// ---------------------------------------------------------------------------

/** @constant {string} Military trail hue (PRD F4, pinned). */

export const TRAIL_COLOR = '#FFB800';

// ---------------------------------------------------------------------------
// Render-behind smoothing (mirrors flights.js): the fleet renders at
// now - RENDER_DELAY_SEC so positions interpolate BETWEEN two known fixes
// instead of extrapolating ahead and snapping back when the next poll lands.
// Removing the delay reintroduces the back/forward oscillation and is a
// regression.
// ---------------------------------------------------------------------------

/** @constant {number} Display latency in seconds (= one poll interval). */

export const RENDER_DELAY_SEC = 15;

/** How far behind the time contacts are drawn: RENDER_DELAY_SEC live, none
 *  following the clock, whose snapshots are loaded ahead of the time. */
export const displayDelayMs = (state) =>
  followsClock(state) ? 0 : RENDER_DELAY_SEC * 1000;

/** @constant {number} Polls an aircraft may miss before removal (transient adsb.lol dropouts). */

// --- Landed-plane fast cull (mirror of flights.js; owner field report
// 2026-07-02: "phantom" planes lingered ~2 min at airports after touchdown).
// The feed's ground flag lags the actual landing, so a landed plane's last
// airborne fixes show it low + slow on the runway; when it then drops out of
// the poll it has landed, not hit a transient gap — evict after ONE missed
// poll. Thresholds: below ~500 ft baro (≈150 m MSL — near-sea-level fields
// only; a high-elevation airport ghost falls back to the normal grace) AND
// below ~45 kts ground speed (≈23 m/s — rollout/taxi; nothing in normal
// FLIGHT is this slow, so cruise planes always keep the full grace).
/** @constant {number} Max baro altitude (ft, MSL) for the landed fast cull (~150 m). */

export const LANDED_ALT_MAX_FT = 500;

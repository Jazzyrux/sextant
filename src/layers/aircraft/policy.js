import * as Cesium from 'cesium';

/**
 * Policy both aircraft layers share: the same values, read by the civil and
 * the military layer alike. Each family keeps its own table for the values
 * that really differ (model radii and caps, display delay, colours, assets)
 * in `layers/<family>/policy.js`, and re-exports this file.
 */

/** Ground billboards render slightly smaller so airport clutter stays visually minor. */
export const GROUND_SCALE = 0.8;

/** The shared 747 asset used by heavy classes in both layers. */
export const PLANE_MODEL_URL = '/models/airplane.glb';

/** Floor so distant models stay visible without ballooning into a min-pixel blob. */
export const MODEL_MIN_PX = 24;

/** Keep the glTF silhouette comparable to the selected 2D glyph at handoff. */
export const TRACKED_MODEL_MIN_PX = 40;

/** Owner-selected close-range tracked-target feel. */
export const TRACKED_MODEL_MAX_PX = 200;

export const MODEL_SCALE = 1;

/** Max concurrent GLBs in cockpit (never raises the map cap). */
export const COCKPIT_MODEL_MAX = 60;

/** Every aircraft GLB is exported nose -X in the shared transform-applied convention. */
export const MODEL_HEADING_OFFSET_DEG = 180;

/** Clean light silhouettes: only a weak diffuse contribution from the textures. */
export const MODEL_COLOR_BLEND_AMOUNT = 0.94;

export const COCKPIT_CONTACT_SIZE_PX = 6;

export const TRACKED_BILLBOARD_SCALE_BY_DISTANCE = new Cesium.NearFarScalar(
  1000,
  3.0,
  8000000,
  0.5,
);

/** Combined cap on trail vertices (backfill + live accumulation). */
export const TRAIL_MAX_POINTS = 2000;

/** Max ground speed (m/s) for the landed fast cull (~45 kts). */
export const LANDED_SPEED_MAX_MPS = 23;

/** Fleet dead-reckoning tick interval (ms) — ~12Hz, not per-frame. */
export const FLEET_DR_INTERVAL_MS = 80;

/** Max ms between rotation passes while the camera is idle. */
export const ROTATION_REFRESH_MS = 1000;

/** Max course slew (deg/s) — well above real turns (≤4°/s), hides fix-boundary
 *  steps. Scaled down toward COURSE_MIN_DPS at low speed (courseSlewCapDps). */
export const COURSE_MAX_DPS = 60;

/** Never spend a long render stall's full elapsed time in one visible course step. */
export const COURSE_SLEW_DT_MAX_SEC = 0.25;

/** Tracked-display reconciliation: a raw position step is absorbed into a
 *  correction offset that decays to zero over this window. */
export const DR_CORRECTION_MS = 900;

/** Failures are counted per selection: a short backoff absorbs a transient
 *  blip, then the layer stops asking until the operator selects something else. */
export const TRACKED_MODEL_MAX_LOAD_FAILS = 3;

export const TRACKED_MODEL_RETRY_BACKOFF_MS = 1500;

/** Boost flip = batched release through the fleet tick. */
export const IR_RELOAD_BATCH = 40;

/** Alpha of a contact that has missed an update or lost its signal. */
export const STALE_ALPHA = 0.45;

/** Whether the layer shows the world clock's time instead of the live feed:
 *  its source declares a timeline and the clock is away from live. */
export const followsClock = (state) => state.timeline?.active() === true;


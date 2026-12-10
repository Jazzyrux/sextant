import * as Cesium from 'cesium';
import { createAircraftState } from '../aircraft/state.js';
import { FlightRecords } from './records.js';
import { createFlightFeed } from './ingestion.js';
import { ENRICH_AMBIENT_BUDGET_CEIL } from './policy.js';

/**
 * Civil-family fields. The canonical state owns the shared allocation order;
 * these are the ones only a live civil feed keeps.
 */
const extra = {
  /** DEV-only explicit-position contacts used by qa-focus-evidence.mjs. */
  afterDetectionObjects: () => ({ _focusEvidenceIds: new Set() }),

  /** @type {number} Fleet ticks run; selects which hidden contacts re-reckon */
  afterFleetTick: () => ({ _fleetTickSeq: 0 }),

  /** @type {(() => void)|null} militaryRegistry active-transition unsubscribe (M2 handoff sweep) */
  afterListeners: () => ({ _milActiveChangeUnsub: null }),

  afterRenderTime: () => ({
    _scratchFleetRenderTime: new Cesium.JulianDate(),
  }),

  /** Sibling scratch: whether the position `_deadReckon` just returned came from
   *  EXTRAPOLATION (coasting past the newest fix, or the pre-history warm-up)
   *  rather than interpolation between two known fixes. The display-floor
   *  corridor needs it — an interpolating contact is walking TOWARD its newest
   *  fix, a coasting one is walking AWAY from it along its course, and warming
   *  the wrong end leaves a coaster permanently ahead of its floor data. */
  afterDrCourseHold: () => ({ _drExtrapolating: false }),

  /** Live live-enrichment scheduler: in-flight lookups, drip timer, queue and
   *  ambient budget. Military has no enrichment, so it owns none of these. */
  afterDisplayCourse: () => ({
    _enrichActive: 0,
    _enrichLastDispatchMs: 0,
    /** @type {ReturnType<typeof setTimeout>|null} pending drip wake-up */
    _enrichDripTimer: null,
    _enrichQueue: [],
    _enrichSeen: new Set(),
    /** Lookup key -> epoch ms before which a failed lookup is not asked again. */
    _enrichRetryAfter: new Map(),
    _enrichAmbientBudget: ENRICH_AMBIENT_BUDGET_CEIL,
    /** Epoch ms the bucket last accounted a refill window from (0 = unset). */
    _enrichAmbientRefillAnchorMs: 0,
  }),

  /** Grounded display floor: per-contact cell hysteresis, the corridor budget
   *  cursor and their scratches. Civil only. */
  afterZoom: () => ({
    /** @type {Cesium.Cartographic} Scratch for the grounded display-floor read. */
    _scratchDisplayCarto: new Cesium.Cartographic(),

    /** @type {Map<string, {cell: {lat: number, lon: number}, effectiveM: number|null,
     *  in: Cesium.Cartesian3, out: Cesium.Cartesian3|null, heldM: number|null,
     *  heldCell: {lat: number, lon: number}|null,
     *  heldTier: 'own'|'neighbor'|null, heldActive: boolean, seeded: boolean,
     *  probeMs: number|null, retiredMs: number|null,
     *  easedM: number|null, easeMs: number|null}>} Per-grounded-contact
     *  display-floor state: the cell it is currently reading (boundary hysteresis),
     *  the last input position and the effective floor that produced the cached
     *  output (rebuild skip), the last floor that actually RESOLVED for it plus the
     *  tier it came from (the hold, below), whether that floor is a REHYDRATED SEED
     *  rather than something measured while the contact stood here (`seeded` — it
     *  ranks below live evidence), and the value the downward ease is currently
     *  displaying while it approaches a lower floor.
     *  Dropped with the contact, and whenever it stops being a grounded billboard. */
    _displayFloorState: new Map(),

    /** @type {number} Poll counter handed to the corridor allocator: it rotates
     *  runs of EQUALLY needy contacts so a tie larger than the budget cycles across
     *  polls instead of the same prefix winning forever. */
    _corridorEpoch: 0,

    /** @type {Cesium.Cartographic} Scratch for the corridor's display-end read. */
    _scratchCorridorCarto: new Cesium.Cartographic(),

    /** @type {Cesium.Cartesian3} Scratch for the corridor's dead-reckon probe. */
    _scratchCorridorPos: new Cesium.Cartesian3(),
  }),
};

const variant = {
  id: 'flights',
  createFeed: createFlightFeed,
  Records: FlightRecords,
  extra,
};

export function createFlightState({ source, services } = {}) {
  return createAircraftState({ variant, source, services });
}

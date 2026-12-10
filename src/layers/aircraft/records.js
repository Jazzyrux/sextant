/**
 * The parts of an aircraft record store that every family shares: snapshot
 * bookkeeping, fix repetition, bounded missing-poll retention, the
 * per-aircraft geoid cache, and the reset/forget lifecycle. What actually
 * differs — the fields a source reports and the airframe facts kept across a
 * reset — arrives in `variant`, never as a family check in this file.
 */
export class FlightRecords {
  constructor({
    geoidHeight,
    cachedGroundFloor,
    floorAltitudeM,
    now = () => Date.now(),
    variant,
  }) {
    this.variant = variant;
    this.services = {
      geoidHeight,
      cachedGroundFloor,
      floorAltitudeM,
    };
    /** The time records are judged at: the layer's clock. */
    this.now = now;
    this.data = new Map();
    // Facts about an airframe, not a moment, kept across a reset.
    this.airframes = new Map();
    this.missingPolls = new Map();
    // Contacts whose last poll re-sent a fix no newer than the one before.
    this.fixRepeated = new Set();
    this.lastSnapshotMs = null;
    this.snapshotAdvanced = true;
    this.geoidNCache = new Map();
    this.geoidReady = false;
  }

  /**
   * Start reading a snapshot taken at `observedAtMs`. A fix re-sent in a
   * newer snapshot marks its contact as not updated; the same snapshot read
   * again does not.
   * @param {number} observedAtMs
   */
  beginSnapshot(observedAtMs) {
    this.snapshotAdvanced =
      !Number.isFinite(observedAtMs) ||
      !Number.isFinite(this.lastSnapshotMs) ||
      observedAtMs > this.lastSnapshotMs;
    if (Number.isFinite(observedAtMs))
      this.lastSnapshotMs = Math.max(
        this.lastSnapshotMs ?? -Infinity,
        observedAtMs,
      );
  }

  /** Note a received fix: the newest fix time, and whether it advanced. */
  _noteFix(id, prevMeta, fixEpochMs) {
    const prevFixMs = prevMeta?.newestFixMs;
    // A fix counts as new only when it moves on by a second: feeds that
    // derive fix time from receipt (readsb `now − seen_pos`, 0.1 s) jitter.
    if (!Number.isFinite(prevFixMs) || fixEpochMs >= prevFixMs + 1000) {
      this.fixRepeated.delete(id);
      return fixEpochMs;
    }
    if (this.snapshotAdvanced) this.fixRepeated.add(id);
    return prevFixMs;
  }

  /** Geoid undulation N for a contact, cached once the grid has loaded. */
  geoidUndulation(icao24, lat, lon) {
    let geoidN = this.geoidNCache.get(icao24);
    if (geoidN === undefined && this.geoidReady) {
      geoidN = this.services.geoidHeight(lat, lon);
      this.geoidNCache.set(icao24, geoidN);
    }
    return geoidN;
  }

  absence(
    id,
    { complete, retainIds, likelyLanded, tracked = false, nowMs = this.now() },
  ) {
    const { MISSING_POLL_LIMIT, LANDED_MISSING_POLL_LIMIT, TRACKED_RETENTION_MS } =
      this.variant.limits;
    const misses = (this.missingPolls.get(id) || 0) + 1;
    // The tracked contact has missed an update: it is stale from the first
    // one, and kept (so the camera keeps its target) until ten minutes after
    // its newest fix, whatever the snapshot says. With no fix time known it
    // takes the ordinary limits below.
    const meta = this.data.get(id);
    const fixMs = meta?.newestFixMs ?? meta?.observedReceiptMs;
    if (tracked && Number.isFinite(fixMs)) {
      if (nowMs - fixMs < TRACKED_RETENTION_MS) {
        this.missingPolls.set(id, misses);
        return 'stale';
      }
      this.missingPolls.delete(id);
      return 'remove';
    }
    // Partial admissions and position-less rows do not prove absence, but
    // retention remains bounded; a likely-landed position-less contact
    // still takes the landed limit.
    if (
      (!complete || (retainIds?.has(id) && !likelyLanded)) &&
      nowMs - (this.data.get(id)?.observedReceiptMs ?? 0) < 300000
    )
      return 'retain';
    const limit = likelyLanded ? LANDED_MISSING_POLL_LIMIT : MISSING_POLL_LIMIT;
    if (misses < limit) {
      this.missingPolls.set(id, misses);
      return 'stale';
    }
    this.missingPolls.delete(id);
    return 'remove';
  }

  /**
   * Forget every observation, as when the world clock jumps to another time.
   * A family that knows facts about an airframe (its type, registration,
   * route, photo) keeps them through its `captureFacts`, for when the contact
   * is seen again; where it was and when is not kept.
   */
  reset() {
    for (const [id, meta] of this.data) {
      const facts = this.variant.captureFacts?.(meta);
      if (facts) this.airframes.set(id, facts);
    }
    this.data.clear();
    this.missingPolls.clear();
    this.fixRepeated.clear();
    this.lastSnapshotMs = null;
    this.snapshotAdvanced = true;
  }

  forget(id) {
    this.data.delete(id);
    this.airframes.delete(id);
    this.missingPolls.delete(id);
    this.fixRepeated.delete(id);
    this.geoidNCache.delete(id);
  }
}

/** Build one family's record class; `variant` carries what differs. */
export function createAircraftRecords(variant) {
  return class FamilyFlightRecords extends FlightRecords {
    constructor(options = {}) {
      super({ ...options, variant });
    }
  };
}

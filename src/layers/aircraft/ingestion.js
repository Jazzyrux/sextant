// Marks English the Layers panel translates when it shows the error. Kept
// local: this module stays free of browser globals (package boundaries).
const msg = (text) => text;

/**
 * Own source acquisition, cancellation, freshness and error backoff for one
 * aircraft family. `tag` names the family in logs and abort errors;
 * `describeStale` turns a snapshot into the panel's freshness error.
 */
export function createAircraftIngestion({
  feed,
  tag,
  getQuery = null,
  applySnapshot,
  setSourceLabel,
  applyPendingTrackingRestore,
  followsClock = () => false,
  describeStale,
  keepCoverage = false,
  errorBackoffMs = 20_000,
}) {
  const queryFor = (viewer) => (getQuery ? getQuery(viewer) : {});

  const methods = {
    async update(viewer, { signal = null } = {}) {
      // Following the world clock, the layer shows the snapshots loadAt
      // applies; polling the live feed would put the live edge among them.
      if (followsClock()) return;
      await acquire(viewer, { signal });
    },

    /**
     * Apply the source's snapshot at world time `atMs` (its timeline says it
     * can answer one), in place of every contact when `replace`. Resolves
     * whether it was applied.
     * @param {number} atMs
     * @param {{signal?: AbortSignal|null, replace?: boolean, viewer?: object}} [options]
     * @returns {Promise<boolean>}
     */
    async loadAt(atMs, { signal = null, replace = false, viewer = null } = {}) {
      // Whatever polls or loads for another time no longer applies.
      if (replace)
        for (const controller of feed._activeUpdateControllers)
          controller.abort();
      return acquire(viewer, { signal, atMs, replace });
    },
  };

  async function acquire(viewer, { signal = null, atMs, replace = false }) {
    const nowMs = Date.now();
    const timed = atMs !== undefined;
    const trackingRefreshEpoch = ++feed._trackingRefreshEpoch;
    feed._lastTrackingRefreshOutcome = {
      epoch: trackingRefreshEpoch,
      status: 'source-unavailable',
      ids: new Set(),
      source: feed._lastSource,
      ...(keepCoverage ? { coverage: feed._lastCoverage } : {}),
    };
    if (!timed && feed._retryAt && nowMs < feed._retryAt) {
      feed._backoff = true;
      return;
    }

    const resourceController = new AbortController();
    feed._activeUpdateControllers.add(resourceController);
    const updateSignal = signal
      ? AbortSignal.any([signal, resourceController.signal])
      : resourceController.signal;
    try {
      updateSignal.throwIfAborted();
      const query = timed ? { ...queryFor(viewer), atMs } : queryFor(viewer);
      const snapshot = await feed._source.getSnapshot(query, {
        signal: updateSignal,
      });
      updateSignal.throwIfAborted();
      // The clock left the live edge while this poll was out.
      if (!timed && followsClock()) return;
      feed._lastStatus = snapshot.status ?? 200;
      const sourceEpochMs = snapshot.observedAtMs;
      const sourceStale = snapshot.stale || snapshot.freshness === 'unknown';
      feed._backoff = sourceStale;
      feed._retryAt = 0;
      // i18n-ignore: English data; the panel shows it through FEED_ERROR_PATTERNS (ui/statusText.js)
      feed._lastError = describeStale(snapshot, sourceStale);
      feed._lastSource = snapshot.source;
      if (keepCoverage) feed._lastCoverage = snapshot.coverage;
      setSourceLabel(feed._lastSource);
      const accepted = timed
        ? applySnapshot(snapshot, viewer, { replace })
        : applySnapshot(snapshot, viewer);
      feed._count = accepted.count;
      // Freshness belongs to the source snapshot, not the moment this browser
      // received a cached 200 response.
      feed._lastUpdate = sourceEpochMs;
      feed._lastTrackingRefreshOutcome = {
        epoch: trackingRefreshEpoch,
        status: 'accepted',
        ids: accepted.ids,
        source: feed._lastSource,
        ...(keepCoverage ? { coverage: feed._lastCoverage } : {}),
      };
      console.log(`[Data:${tag}] Updated: ${feed._count} aircraft`);
      applyPendingTrackingRestore();
      return true;
    } catch (e) {
      if (updateSignal.aborted || e?.name === 'AbortError') {
        throw new DOMException(`${tag} update aborted`, 'AbortError');
      }
      console.warn(`[Data:${tag}] Fetch error:`, e);
      feed._backoff = true;
      // A snapshot at a time is asked again by the clock's follower.
      if (!timed)
        feed._retryAt =
          Date.now() + (e?.retryAfterMs ?? errorBackoffMs);
      feed._lastStatus = e?.status ?? null;
      if (e?.source) {
        feed._lastSource = e.source;
        setSourceLabel(feed._lastSource);
      }
      feed._lastError =
        e?.name === 'LiveSourceError'
          ? e.message
          : msg('Live data unavailable');
      return false;
    } finally {
      feed._activeUpdateControllers.delete(resourceController);
    }
  }

  return { methods };
}

/** Construct a fresh source lifetime and its refresh status. */
export function createAircraftFeed(source, { coverage = null } = {}) {
  const feed = {};
  feed._source = source;
  feed._count = 0;
  feed._lastUpdate = null;
  feed._backoff = false;
  feed._retryAt = 0;
  feed._lastError = null;
  feed._activeUpdateControllers = new Set();
  feed._lastStatus = null;
  feed._lastSource = source?.label || 'Aircraft';
  if (coverage !== null) feed._lastCoverage = coverage;
  feed._trackingRefreshEpoch = 0;
  feed._lastTrackingRefreshOutcome = {
    epoch: 0,
    status: 'unavailable',
    ids: new Set(),
    source: feed._lastSource,
    ...(coverage !== null ? { coverage: null } : {}),
  };
  return feed;
}

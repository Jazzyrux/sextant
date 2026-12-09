/**
 * Couche 1 — état brut. Cache borné des images amont et plancher de rafraîchissement.
 *
 * Ce module ne parle pas HTTP et ne décide pas de la réponse : il garde des
 * octets, compte des entrées et rend la dernière image quand la caméra est
 * encore dans son intervalle. La lecture amont est injectée (`fetchFrame`).
 */

/** Retry a failed fetch sooner than a full refresh window, never under a minute. */
const THROTTLED_FRAME_FAILURE_BACKOFF_MS = 60 * 1000;

export function createFrameCache({
  maxEntries,
  maxEntryBytes,
  maxBytes,
  fetchFrame,
}) {
  const worldFrameCache = new Map();
  const worldFrameInflight = new Map();
  const worldFrameNextAllowedAt = new Map();
  let worldFrameCacheBytes = 0;

  function getWorldFrameCache(cameraId) {
    const entry = worldFrameCache.get(cameraId);
    if (!entry) return null;
    worldFrameCache.delete(cameraId);
    worldFrameCache.set(cameraId, entry);
    return entry;
  }

  function storeWorldFrame(cameraId, image) {
    if (
      !Buffer.isBuffer(image?.body) ||
      image.body.length > maxEntryBytes
    )
      return;
    const previous = worldFrameCache.get(cameraId);
    if (previous) worldFrameCacheBytes -= previous.body.length;
    const entry = {
      body: image.body,
      contentType: image.contentType,
      fetchedAt: Date.now(),
    };
    worldFrameCache.delete(cameraId);
    worldFrameCache.set(cameraId, entry);
    worldFrameCacheBytes += entry.body.length;
    while (
      worldFrameCache.size > maxEntries ||
      worldFrameCacheBytes > maxBytes
    ) {
      const oldestId = worldFrameCache.keys().next().value;
      const oldest = worldFrameCache.get(oldestId);
      worldFrameCache.delete(oldestId);
      worldFrameCacheBytes -= oldest.body.length;
    }
  }

  function setNextAllowedAt(cameraId, at) {
    worldFrameNextAllowedAt.delete(cameraId);
    worldFrameNextAllowedAt.set(cameraId, at);
    while (worldFrameNextAllowedAt.size > 4096) {
      worldFrameNextAllowedAt.delete(
        worldFrameNextAllowedAt.keys().next().value,
      );
    }
  }

  /**
   * Fetch a frame from a provider with a per-camera refresh floor. Inside the
   * floor the last frame is reused; with no frame to reuse the caller gets
   * `{ throttled: true }` and serves a placeholder, so a cadence-limited camera
   * never falls through to the key-bearing Street View fallback. A failed
   * fetch backs off for a minute (capped at the floor) instead of a full
   * window.
   */
  async function fetchThrottled(source, cameraId, frameUrl) {
    const cached = getWorldFrameCache(cameraId);
    const rawRefreshMs = Number(source?.frameRefreshMs);
    const refreshMs =
      Number.isFinite(rawRefreshMs) && rawRefreshMs > 0
        ? rawRefreshMs
        : 5 * 60 * 1000;
    const now = Date.now();
    if (cached && now - cached.fetchedAt < refreshMs) {
      return { ok: true, ...cached, cached: true };
    }

    const inflight = worldFrameInflight.get(cameraId);
    if (inflight) return inflight;
    const stale = cached
      ? {
          ok: true,
          body: cached.body,
          contentType: cached.contentType,
          stale: true,
        }
      : null;
    const nextAllowedAt = worldFrameNextAllowedAt.get(cameraId) || 0;
    if (now < nextAllowedAt) return stale || { ok: false, throttled: true };
    if (!frameUrl) return stale;
    setNextAllowedAt(cameraId, now + refreshMs);
    let request;
    request = fetchFrame(frameUrl)
      .then((image) => {
        if (image?.ok) {
          storeWorldFrame(cameraId, image);
          return image;
        }
        setNextAllowedAt(
          cameraId,
          Date.now() + Math.min(refreshMs, THROTTLED_FRAME_FAILURE_BACKOFF_MS),
        );
        return stale || image;
      })
      .finally(() => {
        if (worldFrameInflight.get(cameraId) === request)
          worldFrameInflight.delete(cameraId);
      });
    worldFrameInflight.set(cameraId, request);
    return request;
  }

  return { fetchThrottled };
}

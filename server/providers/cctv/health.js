/**
 * Couche 1 — état brut. Registre de santé des caméras, en mémoire.
 *
 * Ce module ne connaît ni `http`, ni `fetch`, ni le catalogue : il range et
 * relit des entrées. La route décide seule ce qu'elle publie.
 */
export function createCctvHealth({ maxEntries }) {
  /** @type {Map<string,{id:string,status:string,sourceKind:string,label:string,message:string,updatedAt:number}>} */
  const health = new Map();

  /** Update the health entry for a camera, evicting the oldest entry if at capacity. */
  const set = (cameraId, patch) => {
    // Evict oldest entries if the health map grows beyond the cap
    if (!health.has(cameraId) && health.size >= maxEntries) {
      const oldest = health.keys().next().value;
      health.delete(oldest);
    }
    const prev = health.get(cameraId) || {};
    health.set(cameraId, {
      id: cameraId,
      status: patch.status || prev.status || 'unknown',
      sourceKind: patch.sourceKind || prev.sourceKind || 'unknown',
      label: patch.label || prev.label || '',
      message: patch.message || prev.message || '',
      updatedAt: Date.now(),
    });
  };

  /** Snapshot all camera health entries as an array. */
  const list = () => Array.from(health.values());

  return { set, list };
}

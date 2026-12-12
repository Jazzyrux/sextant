/**
 * Une seule façon de lire une entrée du catalogue, côté page.
 *
 * `scripts/build-layer-snapshots.mjs` écrit un fichier `data/layers/<id>.json`
 * par couche lisible : le même contenu que la route `/api/world/read`, lue par
 * le même lecteur. Un site servi sans serveur (statique) ne peut pas répondre
 * sur `/api/…` : il renvoie la page elle-même. Ce module essaie la route
 * d'abord, et lit le relevé statique quand la route ne rend pas du JSON.
 *
 * Une réponse de la route qui est du JSON fait foi, refus compris : une source
 * qui a refusé de répondre n'est jamais remplacée par un vieux relevé.
 */

/** Où le build écrit les relevés, dans le paquet publié. */
export const SNAPSHOT_DIR = 'data/layers';

/** L'adresse de la route qui lit une entrée maintenant. */
export const API_READ_PATH = '/api/world/read';

/** L'adresse d'un relevé statique, sous la base du site. */
export function snapshotUrl(id, base = '/') {
  const prefix = String(base || '/').endsWith('/')
    ? String(base || '/')
    : `${base}/`;
  return `${prefix}${SNAPSHOT_DIR}/${encodeURIComponent(String(id || ''))}.json`;
}

/** Le corps, quand c'est vraiment du JSON ; `null` pour une page HTML. */
async function readJson(response) {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Read one catalogue entry: the route when it answers JSON, the published
 * snapshot otherwise. The payload is the route's own payload, plus `via`,
 * which says where it came from.
 *
 * @param {string} id
 * @param {{fetchImpl?: Function, signal?: AbortSignal, base?: string}} [options]
 */
export async function readWorldEntry(
  id,
  {
    fetchImpl = (...args) => fetch(...args),
    signal,
    base = import.meta?.env?.BASE_URL || '/',
  } = {},
) {
  const abort = signal ? { signal } : {};
  let routeReason = null;
  try {
    const response = await fetchImpl(
      `${API_READ_PATH}?id=${encodeURIComponent(String(id || ''))}`,
      { headers: { Accept: 'application/json' }, cache: 'no-store', ...abort },
    );
    const payload = await readJson(response);
    // Any JSON is the route's word, an error code included: a source that
    // refused is never replaced by an older snapshot. Only a body that is not
    // JSON — the page a static host sends on every path — falls through.
    if (payload)
      return {
        ...payload,
        ok: payload.ok === true && response.ok,
        via: 'api',
        status: response.status,
      };
    routeReason = response.ok
      ? 'la route ne rend pas de JSON'
      : `HTTP ${response.status}`;
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    routeReason = error?.message || 'route injoignable';
  }

  const response = await fetchImpl(snapshotUrl(id, base), {
    headers: { Accept: 'application/json' },
    ...abort,
  });
  if (!response.ok)
    throw new Error(`${routeReason} · relevé introuvable (${response.status})`);
  const payload = await readJson(response);
  if (!payload) throw new Error(`${routeReason} · relevé statique illisible`);
  return { ...payload, via: 'snapshot', status: response.status };
}

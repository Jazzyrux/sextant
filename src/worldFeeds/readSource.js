/**
 * Une seule façon de lire une entrée du catalogue, côté page.
 *
 * `scripts/build-layer-snapshots.mjs` écrit un fichier `data/layers/<id>.json`
 * par couche lisible et un fichier `data/catalogue.json` pour le catalogue :
 * le même contenu que les routes `/api/world/read` et `/api/world/catalogue`,
 * lu par le même lecteur. Un site servi sans serveur (statique) ne peut pas
 * répondre sur `/api/…` : il renvoie la page elle-même. Ce module essaie la
 * route d'abord, et lit le relevé statique quand la route ne rend pas du JSON.
 *
 * Une réponse de la route qui est du JSON fait foi, refus compris : une source
 * qui a refusé de répondre n'est jamais remplacée par un vieux relevé.
 */

/** Où le build écrit les relevés de couche, dans le paquet publié. */
export const SNAPSHOT_DIR = 'data/layers';

/** Où le build écrit le relevé du catalogue, dans le paquet publié. */
export const CATALOGUE_SNAPSHOT_PATH = 'data/catalogue.json';

/** L'adresse de la route qui lit une entrée maintenant. */
export const API_READ_PATH = '/api/world/read';

/** L'adresse de la route qui sert le registre. */
export const API_CATALOGUE_PATH = '/api/world/catalogue';

/** Un chemin du paquet publié, sous la base du site. */
function underBase(path, base = '/') {
  const prefix = String(base || '/').endsWith('/')
    ? String(base || '/')
    : `${base}/`;
  return `${prefix}${path}`;
}

/** L'adresse d'un relevé statique de couche, sous la base du site. */
export function snapshotUrl(id, base = '/') {
  return underBase(
    `${SNAPSHOT_DIR}/${encodeURIComponent(String(id || ''))}.json`,
    base,
  );
}

/** L'adresse du relevé statique du catalogue, sous la base du site. */
export function catalogueSnapshotUrl(base = '/') {
  return underBase(CATALOGUE_SNAPSHOT_PATH, base);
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

/** La route, quand elle répond du JSON ; sinon la raison de son silence. */
async function tryRoute(url, { fetchImpl, abort }) {
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...abort,
    });
    const payload = await readJson(response);
    // Any JSON is the route's word, an error code included: a source that
    // refused is never replaced by an older snapshot. Only a body that is not
    // JSON — the page a static host sends on every path — falls through.
    if (payload)
      return {
        payload: { ...payload, ok: payload.ok === true && response.ok },
        status: response.status,
      };
    return {
      reason: response.ok
        ? 'la route ne rend pas de JSON'
        : `HTTP ${response.status}`,
    };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return { reason: error?.message || 'route injoignable' };
  }
}

/**
 * The route first, its published snapshot otherwise. `what` names the file in
 * the error, so a missing catalogue never reads like a missing layer.
 */
async function readOne({
  routeUrl,
  snapshotFile,
  what,
  fetchImpl,
  abort,
  base,
}) {
  const route = await tryRoute(routeUrl, { fetchImpl, abort });
  if (route.payload)
    return { ...route.payload, via: 'api', status: route.status };

  const response = await fetchImpl(underBase(snapshotFile, base), {
    headers: { Accept: 'application/json' },
    ...abort,
  });
  if (!response.ok)
    throw new Error(
      `${route.reason} · ${what} introuvable (${response.status})`,
    );
  const payload = await readJson(response);
  if (!payload) throw new Error(`${route.reason} · relevé statique illisible`);
  return { ...payload, via: 'snapshot', status: response.status };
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
  return readOne({
    routeUrl: `${API_READ_PATH}?id=${encodeURIComponent(String(id || ''))}`,
    snapshotFile: `${SNAPSHOT_DIR}/${encodeURIComponent(String(id || ''))}.json`,
    what: 'relevé',
    fetchImpl,
    abort,
    base,
  });
}

/**
 * Read the catalogue itself: the route when it answers JSON, the published
 * `data/catalogue.json` otherwise. Same reader, same rule as an entry.
 *
 * @param {{fetchImpl?: Function, signal?: AbortSignal, base?: string}} [options]
 */
export async function readWorldCatalogue({
  fetchImpl = (...args) => fetch(...args),
  signal,
  base = import.meta?.env?.BASE_URL || '/',
} = {}) {
  const abort = signal ? { signal } : {};
  return readOne({
    routeUrl: API_CATALOGUE_PATH,
    snapshotFile: CATALOGUE_SNAPSHOT_PATH,
    what: 'catalogue',
    fetchImpl,
    abort,
    base,
  });
}

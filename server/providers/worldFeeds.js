/**
 * Routes du catalogue worldmonitor repris par ATLAS.
 *
 * `GET /api/world/catalogue` sert le registre : identifiant, libellé,
 * catégorie, fournisseur, attribution, licence de la source, état d'accès.
 * `GET /api/world/read?id=<entree>` lit une entrée maintenant, avec le lecteur
 * d'ATLAS, et rend un chiffre réel et l'heure de lecture.
 *
 * Le navigateur ne choisit jamais une adresse : seules les adresses du registre
 * sont jointes. Une entrée qui demande une clé ou un jeu embarqué répond
 * `ok:false` avec sa raison, sans appel réseau. Rien n'est simulé.
 */
import { readResponseTextCapped } from './common/http.js';
import { publicCatalogue, worldEntry, isReadable } from '../../src/worldFeeds/registry.mjs';
import { readEntry, readFeedItems, MAX_POINTS } from '../../src/worldFeeds/readers.mjs';

export const WORLD_ROUTE = '/api/world';
const READ_TIMEOUT_MS = 15_000;
const READ_CACHE_MS = 120_000;
const FEED_CACHE_MS = 300_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const USER_AGENT = 'ATLAS/0.3 (sextant; catalogue de couches ouvertes)';

/** Every sample region the aircraft reader joins, so the count is not one city. */
export const AIRCRAFT_REGIONS = Object.freeze([
  Object.freeze({ lat: 48.85, lon: 2.35 }),
  Object.freeze({ lat: 40.71, lon: -74.0 }),
  Object.freeze({ lat: 34.05, lon: -118.24 }),
  Object.freeze({ lat: 35.68, lon: 139.69 }),
  Object.freeze({ lat: 25.2, lon: 55.27 }),
  Object.freeze({ lat: -23.55, lon: -46.63 }),
]);

function regionUrl(lat, lon) {
  return `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/200`;
}

class ReadError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

function unreachable(entry, error) {
  return {
    ok: false,
    id: entry.id,
    label: entry.label ?? entry.name,
    provider: entry.provider,
    sourceUrl: entry.sourceUrl ?? entry.url,
    attribution: entry.attribution,
    license: entry.license,
    reason: error?.message || 'source injoignable',
    readAt: Date.now(),
  };
}

/**
 * Build the route handlers. Exposed for tests; the plugin wraps them.
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {() => number} [options.now]
 */
export function createWorldFeedsHandler({
  fetchImpl = (...args) => fetch(...args),
  now = Date.now,
  readCacheMs = READ_CACHE_MS,
  feedCacheMs = FEED_CACHE_MS,
  timeoutMs = READ_TIMEOUT_MS,
} = {}) {
  const cache = new Map();
  const inflight = new Map();
  // Flights and military read the same six regions. Reading them one after the
  // other for two layers earned a 429 from the source, so the documents are
  // read once and shared, and the regions are joined in order.
  let aircraft = null;

  async function fetchDocument(url, accept) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { Accept: accept, 'User-Agent': USER_AGENT },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok)
        throw new ReadError(`HTTP ${response.status} sur la source`, 502);
      return await readResponseTextCapped(
        response,
        MAX_BODY_BYTES,
        controller.signal,
      );
    } catch (error) {
      if (error instanceof ReadError) throw error;
      if (error?.name === 'AbortError') throw new ReadError('delai depasse', 504);
      throw new ReadError(error?.message || 'source injoignable', 502);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readLayer(entry) {
    if (entry.reader === 'adsb' || entry.reader === 'adsb-military') {
      if (!aircraft || now() - aircraft.at > READ_CACHE_MS) {
        const documents = [];
        for (const region of AIRCRAFT_REGIONS) {
          const text = await fetchDocument(
            regionUrl(region.lat, region.lon),
            'application/json',
          );
          documents.push(JSON.parse(text));
        }
        aircraft = { at: now(), documents };
      }
      const merged = { ac: aircraft.documents.flatMap((doc) => doc?.ac || []) };
      return { ...readEntry(entry, merged), sample: AIRCRAFT_REGIONS.length };
    }
    const text = await fetchDocument(
      entry.sourceUrl,
      entry.reader === 'array' || entry.reader === 'eonet'
        ? 'application/json'
        : 'application/json, application/geo+json',
    );
    let document;
    try {
      document = JSON.parse(text);
    } catch {
      throw new ReadError('reponse qui n est pas du JSON');
    }
    return readEntry(entry, document);
  }

  async function readFeed(entry) {
    const text = await fetchDocument(entry.url, 'application/rss+xml, application/atom+xml, application/xml, text/xml');
    return readFeedItems(text);
  }

  async function load(entry) {
    const hasCache = cache.get(entry.id);
    const ttl = entry.url ? feedCacheMs : readCacheMs;
    if (hasCache && now() - hasCache.at < ttl) return hasCache.payload;
    if (inflight.has(entry.id)) return inflight.get(entry.id);
    const promise = (async () => {
      try {
        const result = entry.url ? await readFeed(entry) : await readLayer(entry);
        const points = Array.isArray(result.points) ? result.points : [];
        return {
          ok: true,
          id: entry.id,
          label: entry.label ?? entry.name,
          provider: entry.provider,
          sourceUrl: entry.sourceUrl ?? entry.url,
          attribution: entry.attribution,
          license: entry.license,
          unit: entry.unit || (entry.url ? 'articles' : 'points'),
          count: result.count,
          points: points.slice(0, MAX_POINTS),
          drawn: Math.min(points.length, MAX_POINTS),
          readAt: now(),
          ...(result.sample ? { sample: result.sample } : {}),
          ...(entry.sample ? { sampleNote: entry.sample } : {}),
        };
      } catch (error) {
        return unreachable(entry, error);
      } finally {
        inflight.delete(entry.id);
      }
    })();
    inflight.set(entry.id, promise);
    const payload = await promise;
    cache.set(entry.id, { at: now(), payload });
    return payload;
  }

  function send(res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  async function handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, { ok: false, error: 'Method Not Allowed' });
      return;
    }
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '');
    try {
      if (path === '/catalogue' || path === '') {
        send(res, 200, { ok: true, ...publicCatalogue(), readAt: now() });
        return;
      }
      if (path === '/read') {
        const entry = worldEntry(url.searchParams.get('id'));
        if (!entry) {
          send(res, 404, { ok: false, reason: 'entree inconnue du registre' });
          return;
        }
        if (!isReadable(entry)) {
          send(res, 200, {
            ok: false,
            id: entry.id,
            label: entry.label ?? entry.name,
            provider: entry.provider,
            license: entry.license,
            reason: entry.reason || 'entree non lisible ici',
            readAt: now(),
          });
          return;
        }
        send(res, 200, await load(entry));
        return;
      }
      send(res, 404, { ok: false, reason: 'route inconnue' });
    } catch (error) {
      send(res, 502, { ok: false, reason: error?.message || 'lecture impossible' });
    }
  }

  return { handle, regions: AIRCRAFT_REGIONS };
}

/** Vite plugin mounting `/api/world`. */
export function worldFeedsProxy(options = {}) {
  const install = (server) => {
    const { handle } = createWorldFeedsHandler(options);
    // The mount strips `/api/world`: the handler routes on `/catalogue` and
    // `/read` and answers 404 for anything else under the prefix.
    server.middlewares.use(WORLD_ROUTE, (req, res) => handle(req, res));
  };
  return {
    name: 'world-feeds-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

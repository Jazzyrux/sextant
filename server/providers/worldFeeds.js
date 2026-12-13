/**
 * Routes du catalogue worldmonitor repris par ATLAS.
 *
 * `GET /api/world/catalogue` sert le registre : identifiant, libellé,
 * catégorie, fournisseur, attribution, licence de la source, état d'accès.
 * `GET /api/world/read?id=<entree>` lit une entrée maintenant, avec le lecteur
 * d'ATLAS, et rend un chiffre réel et l'heure de lecture. Le relevé en cache
 * porte tous les points lus ; `offset` et `limit` découpent la réponse HTTP en
 * pages pour que la page les dessine au fur et à mesure, sans jamais couper le
 * relevé. Sans `limit`, toute la série part d'un coup.
 *
 * Le navigateur ne choisit jamais une adresse : seules les adresses du registre
 * sont jointes. Une entrée qui demande une clé ou qui n'a pas de source lisible
 * répond `ok:false` avec sa raison mesurée, sans appel réseau. Rien n'est
 * simulé.
 *
 * Une famille de source = un lecteur. Les familles qui joignent plusieurs
 * adresses (aéronefs, alertes canadiennes, interférence GPS) le font ici, une
 * fois, et rendent un seul résultat borné.
 */
import { readResponseTextCapped } from './common/http.js';
import {
  portCountUrl,
  portPageUrl,
  PORTS_PAGE_SIZE,
} from '../../src/worldFeeds/layers/worldPorts.mjs';
import {
  publicCatalogue,
  worldEntry,
  isReadable,
} from '../../src/worldFeeds/registry.mjs';
import {
  readCanadaAlerts,
  readEntry,
  readFeedItems,
  GPSJAM_RESOLUTION,
  readGpsJamCells,
  readGpsJamManifest,
} from '../../src/worldFeeds/readers.mjs';

export const WORLD_ROUTE = '/api/world';
const READ_TIMEOUT_MS = 15_000;
const READ_CACHE_MS = 120_000;
const FEED_CACHE_MS = 300_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const USER_AGENT = 'ATLAS/0.3 (sextant; catalogue de couches ouvertes)';
// adsb.lol answers 429 when its addresses are read back to back: measured on
// 2026-12-11. One second between two reads of the same host keeps every family
// whole instead of losing one to the limiter.
const HOST_PAUSE_MS = 1_000;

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

/** Une pause nommée : le limiteur de Wikidata se compte en minutes. */
function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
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
  pauseMs = HOST_PAUSE_MS,
} = {}) {
  const cache = new Map();
  const inflight = new Map();
  // The pause is per host, not per family: flights, military and emergencies all
  // read adsb.lol, and three families reading it in turn is what earned the 429.
  const lastReadByHost = new Map();
  // Flights and military read the same six regions. Reading them one after the
  // other for two layers earned a 429 from the source, so the documents are
  // read once and shared, and the regions are joined in order.
  let aircraft = null;

  /** Bounds a route may lower for one entry, declared in the measurement. */
  function boundsOf(entry) {
    return {
      maxBytes: Number(entry.maxBytes) || MAX_BODY_BYTES,
      timeoutMs: Number(entry.timeoutMs) || timeoutMs,
    };
  }

  async function paceHost(url) {
    if (!pauseMs) return;
    const host = new URL(url).host;
    const wait = (lastReadByHost.get(host) || 0) + pauseMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastReadByHost.set(host, Date.now());
  }

  async function fetchDocument(url, accept, bounds, extraHeaders) {
    await paceHost(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), bounds.timeoutMs);
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: accept,
          'User-Agent': USER_AGENT,
          ...extraHeaders,
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok)
        throw new ReadError(`HTTP ${response.status} sur la source`, 502);
      return await readResponseTextCapped(
        response,
        bounds.maxBytes,
        controller.signal,
      );
    } catch (error) {
      if (error instanceof ReadError) throw error;
      if (error?.name === 'AbortError')
        throw new ReadError('delai depasse', 504);
      if (error?.code === 'RESPONSE_TOO_LARGE')
        throw new ReadError('reponse trop volumineuse pour ce plafond', 502);
      throw new ReadError(error?.message || 'source injoignable', 502);
    } finally {
      clearTimeout(timer);
    }
  }

  function parseJson(text, label) {
    try {
      return JSON.parse(text);
    } catch {
      throw new ReadError(`${label} : reponse qui n est pas du JSON`);
    }
  }

  async function readJson(url, accept, bounds, label) {
    return parseJson(await fetchDocument(url, accept, bounds), label || url);
  }

  /** Geography family: one GeoJSON document, one point per feature. */
  function acceptOf(entry) {
    if (entry.reader === 'open511')
      return 'application/json, application/geo+json';
    return 'application/json';
  }

  /** One aircraft loader for the three ADS-B readers: regions or squawk codes. */
  async function readAircraftDocuments(urls, bounds) {
    const documents = [];
    for (const url of urls)
      documents.push(
        await readJson(url, 'application/json', bounds, 'adsb.lol'),
      );
    return documents;
  }

  async function loadAircraft(entry, bounds) {
    if (entry.sources) {
      const documents = await readAircraftDocuments(
        entry.sources.map((source) => source.url),
        bounds,
      );
      return readEntry(entry, {
        ac: documents.flatMap((doc) => doc?.ac || []),
      });
    }
    if (!aircraft || now() - aircraft.at > readCacheMs) {
      aircraft = {
        at: now(),
        documents: await readAircraftDocuments(
          AIRCRAFT_REGIONS.map((region) => regionUrl(region.lat, region.lon)),
          bounds,
        ),
      };
    }
    const merged = { ac: aircraft.documents.flatMap((doc) => doc?.ac || []) };
    return { ...readEntry(entry, merged), sample: AIRCRAFT_REGIONS.length };
  }

  async function loadCanadaAlerts(entry, bounds) {
    const urls = new Map(
      (entry.sources || []).map((source) => [source.role, source.url]),
    );
    const [bc, sask, alberta] = await Promise.all([
      readJson(urls.get('bc'), 'application/json', bounds, 'BC'),
      readJson(urls.get('sask'), 'application/json', bounds, 'Saskatchewan'),
      fetchDocument(urls.get('alberta'), 'application/atom+xml', bounds),
    ]);
    return readCanadaAlerts({ bc, sask, alberta });
  }

  async function loadGpsJam(entry, bounds) {
    // The manifest publishes the newest day and the source's own count of cells
    // with degraded navigation. That published figure is the count: a count of
    // our own rows would be a different number under the same name.
    const latest = readGpsJamManifest(
      await fetchDocument(entry.sourceUrl, 'text/csv', bounds),
    );
    // The manifest names the newest day; the day file names its cells. The
    // source publishes no coordinate, so the point of a cell is its centre.
    const name = `${latest.date}-h3_${GPSJAM_RESOLUTION}.csv`;
    const cells = readGpsJamCells(
      await fetchDocument(
        `https://gpsjam.org/data/${name}`,
        'text/csv',
        bounds,
        'gpsjam',
      ),
    );
    const points = cells.map((cell) => ({
      lon: cell.lon,
      lat: cell.lat,
      title: `${cell.bad} / ${cell.bad + cell.good}`,
      meta: `cellule ${cell.hex}`,
    }));
    return {
      count: cells.length,
      points,
      sample: latest.date,
      meta: {
        'Report Date': latest.date,
        Fichier: name,
        'Point dérivé': `point = centre de la cellule H3 ${GPSJAM_RESOLUTION}`,
      },
    };
  }

  /**
   * World Port Index : le total d'abord, puis une page d'objets à la fois.
   * Le lecteur vérifie que les pages couvrent le total avant de rendre la
   * couche ; une page manquante est donc une lecture refusée, jamais un relevé
   * partiel écrit sous le nom de la source.
   */
  async function loadWorldPorts(entry, bounds) {
    const count = parseJson(
      await fetchDocument(portCountUrl(entry), 'application/json', bounds),
      'World Port Index',
    );
    const total = Number(count?.count);
    if (!Number.isFinite(total))
      throw new ReadError('World Port Index : compte publie illisible');
    const pageSize = Math.min(
      Number(entry.pageSize) || PORTS_PAGE_SIZE,
      PORTS_PAGE_SIZE,
    );
    const pages = [];
    for (let offset = 0; offset < total; offset += pageSize) {
      pages.push(
        parseJson(
          await fetchDocument(
            portPageUrl(entry, offset),
            'application/json',
            bounds,
          ),
          'World Port Index',
        ),
      );
    }
    return readEntry(entry, {
      pages,
      total,
      readAt: new Date(now()).toISOString(),
    });
  }

  async function readLayer(entry) {
    const bounds = boundsOf(entry);
    switch (entry.reader) {
      case 'adsb':
      case 'adsb-military':
      case 'adsb-emergency':
        return loadAircraft(entry, bounds);
      case 'canada-alerts':
        return loadCanadaAlerts(entry, bounds);
      case 'gpsjam':
        return loadGpsJam(entry, bounds);
      case 'arcgis-ports':
        return loadWorldPorts(entry, bounds);
      case 'gppd':
        // One CSV document: the count and the points are every located row.
        return readEntry(
          entry,
          await fetchDocument(entry.sourceUrl, 'text/csv', bounds),
        );
      case 'csv':
        // A delimited list read by its named headers: records, no coordinates.
        return readEntry(
          entry,
          await fetchDocument(entry.sourceUrl, 'text/csv', bounds),
        );
      case 'happiness': {
        // The fact is a CSV, the position a separate country reference: both
        // are read once, by the bounds and the cache of the entry.
        const [scores, countries] = await Promise.all([
          fetchDocument(entry.sourceUrl, 'text/csv', bounds),
          readJson(
            entry.pairUrl,
            'application/json',
            bounds,
            'Banque mondiale',
          ),
        ]);
        return readEntry({ ...entry, pairDocument: countries }, scores);
      }
      case 'wikidata':
        // One JSON answer from the query service: points as the source wrote
        // them. The service refuses an agent that names no contact point, so
        // the entry states its own and it is sent as is.
        return readEntry(
          entry,
          parseJson(
            await fetchDocument(entry.sourceUrl, 'application/json', bounds, {
              'User-Agent': entry.userAgent,
            }),
            'Wikidata',
          ),
        );
      case 'wikidata-counted-paged': {
        // Une classe entière ne tient pas dans une réponse : le service de
        // requête s'arrête à 60 s et 51 394 canaux dépassent ce budget. Les
        // pages sont lues dans l'ordre, sans plafond de points ; une page plus
        // courte que le pas est la dernière. Une classe qui épuise `maxPages`
        // lève une erreur au lieu de rendre un relevé partiel.
        const headers = { 'User-Agent': entry.userAgent };
        const pageSize = Math.max(1, Number(entry.pageSize) || 5000);
        const maxPages = Math.max(1, Number(entry.maxPages) || 1000);
        const bindings = [];
        // Le curseur est l'objet de la dernière ligne lue ; il remplace un
        // OFFSET, que le service abandonne au bout de 60 s sur 51 000 lignes.
        let after = null;
        for (let page = 0; page < maxPages; page += 1) {
          if (page > 0 && entry.pauseMs) await pause(Math.min(entry.pauseMs, 61_000));
          let document;
          try {
            document = parseJson(
              await fetchDocument(
                entry.pageUrl(after, pageSize),
                'application/json',
                bounds,
                headers,
              ),
              'Wikidata',
            );
          } catch (error) {
            // Le limiteur répond 429 quand deux pages se suivent de trop près.
            if (!/429/.test(String(error?.message || error))) throw error;
            await pause(61_000);
            document = parseJson(
              await fetchDocument(
                entry.pageUrl(after, pageSize),
                'application/json',
                bounds,
                headers,
              ),
              'Wikidata',
            );
          }
          const rows = Array.isArray(document?.results?.bindings)
            ? document.results.bindings
            : [];
          bindings.push(...rows);
          if (rows.length < pageSize) break;
          const last = String(rows[rows.length - 1]?.item?.value || '');
          if (!last)
            throw new ReadError(
              `${entry.label || entry.id} : page sans objet pour continuer`,
            );
          after = last;
          if (page + 1 >= maxPages)
            throw new ReadError(
              `${entry.label || entry.id} : ${maxPages} pages lues, la classe continue`,
            );
        }
        const tally = parseJson(
          await fetchDocument(entry.pairUrl, 'application/json', bounds, headers),
          'Wikidata',
        );
        // Le document est déjà paginé : `readEntry` lit le même format que la
        // lecture d'une seule réponse, donc il garde ce lecteur-là.
        return readEntry(
          { ...entry, reader: 'wikidata-counted', pairDocument: tally },
          { results: { bindings } },
        );
      }
      case 'wikidata-counted': {
        // Deux requetes : les objets geolocalises, et le compte de la classe
        // avec et sans P625. Le plafond de points ne fausse pas le compte.
        const headers = { 'User-Agent': entry.userAgent };
        const [places, tally] = await Promise.all([
          fetchDocument(entry.sourceUrl, 'application/json', bounds, headers),
          fetchDocument(entry.pairUrl, 'application/json', bounds, headers),
        ]);
        return readEntry({ ...entry, pairDocument: parseJson(tally, 'Wikidata') }, parseJson(places, 'Wikidata'));
      }
      case 'ofac-sdn':
        // Même route que l'export européen : un XML publié, des fiches, aucune
        // coordonnée. L'export OFAC pèse 29,7 Mo : l'entrée porte ses bornes.
        return readEntry(
          entry,
          await fetchDocument(
            entry.sourceUrl,
            'application/xml, text/xml',
            bounds,
          ),
        );
      case 'sanctions-xml':
        // A published XML export read by the one XML reader: records, no
        // coordinates. The document is ~27 MB, so its entry carries its own
        // bounds and the read is cached like every other source.
        return readEntry(
          entry,
          await fetchDocument(
            entry.sourceUrl,
            'application/xml, text/xml',
            bounds,
          ),
        );
      default:
        return readEntry(
          entry,
          await readJson(entry.sourceUrl, acceptOf(entry), bounds),
        );
    }
  }

  async function readFeed(entry) {
    const text = await fetchDocument(
      entry.url,
      'application/rss+xml, application/atom+xml, application/xml, text/xml',
      boundsOf(entry),
    );
    return readFeedItems(text);
  }

  async function load(entry) {
    const hasCache = cache.get(entry.id);
    const ttl =
      Number(entry.cacheMs) || (entry.url ? feedCacheMs : readCacheMs);
    if (hasCache && now() - hasCache.at < ttl) return hasCache.payload;
    if (inflight.has(entry.id)) return inflight.get(entry.id);
    const promise = (async () => {
      try {
        const result = entry.url
          ? await readFeed(entry)
          : await readLayer(entry);
        const points = Array.isArray(result.points) ? result.points : [];
        return {
          ok: true,
          // When a source publishes no update date, the layer shows this read
          // time, announced as a read time — never as a publication date.
          readAt: now(),
          id: entry.id,
          label: entry.label ?? entry.name,
          provider: entry.provider,
          sourceUrl: entry.sourceUrl ?? entry.url,
          attribution: entry.attribution,
          license: entry.license,
          unit: entry.unit || (entry.url ? 'articles' : 'points'),
          count: result.count,
          // A delimited list carries records, not points; both travel so the
          // layer can show what the source published without recomputing it.
          ...(result.records ? { records: result.records } : {}),
          ...(result.meta ? { meta: result.meta } : {}),
          // Un lecteur qui plafonnerait ses points dirait ce qu'il a stocké et
          // ce que la source publie : la limite voyage avec le relevé. Aucun
          // lecteur du registre ne plafonne.
          ...(result.limite ? { limite: result.limite } : {}),
          // Every stored point is drawn, and the stored total says so. A page
          // narrows `points` and `drawn`; it never narrows `stored`.
          points,
          stored: points.length,
          drawn: points.length,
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

  /**
   * Une page du relevé complet, sans rien perdre.
   *
   * Le relevé en cache porte tous les points. `offset` et `limit` découpent la
   * réponse HTTP pour que le navigateur reçoive des paquets de quelques
   * milliers de points et les dessine au fur et à mesure ; ils ne coupent pas
   * le relevé. Sans `limit`, toute la série part d'un coup.
   */
  function pageOf(payload, { offset = 0, limit = 0 } = {}) {
    if (payload?.ok !== true) return payload;
    const all = Array.isArray(payload.points) ? payload.points : [];
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    const size = Number(limit) > 0 ? Math.floor(Number(limit)) : 0;
    const end = size > 0 ? Math.min(all.length, start + size) : all.length;
    const page = all.slice(start, end);
    return {
      ...payload,
      points: page,
      stored: all.length,
      total: all.length,
      drawn: page.length,
      offset: start,
      // `limit: 0` means “the whole series”, and it says so.
      limit: size || all.length,
      hasMore: end < all.length,
      nextOffset: end < all.length ? end : null,
    };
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
            access: entry.access,
            reason: entry.reason || 'entree non lisible ici',
            readAt: now(),
          });
          return;
        }
        send(
          res,
          200,
          pageOf(await load(entry), {
            offset: url.searchParams.get('offset'),
            limit: url.searchParams.get('limit'),
          }),
        );
        return;
      }
      send(res, 404, { ok: false, reason: 'route inconnue' });
    } catch (error) {
      send(res, 502, {
        ok: false,
        reason: error?.message || 'lecture impossible',
      });
    }
  }

  // The build step writes the same payloads as files, so it reads through the
  // one `load` above: one reader, one cache policy, no second code path.
  return { handle, read: load, regions: AIRCRAFT_REGIONS };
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

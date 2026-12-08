import { strictFetch } from './fetch.js';
// NOAA NHC active storms and their official forecast geometry, from a Worker.
//
// Published edition of `server/providers/cyclones.js`: the same fixed upstreams
// (CurrentStorms.json and the NHC tropical weather summary MapServer), the same
// validation of advisory ids, positions and geometry, the same response shape,
// including per-storm `geometryStatus` so a storm whose cone could not be read
// is never drawn with a stale track.

const STATUS_URL = 'https://www.nhc.noaa.gov/CurrentStorms.json';
const GIS =
  'https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather_summary/MapServer';
const HOUR = 3600_000;
const COVERAGE =
  'Atlantic and eastern/central North Pacific; not worldwide cyclone coverage.';
const TIMEOUT_MS = 12_000;
const CACHE_MS = 300_000;

const LAYERS = [
  { id: 5, cap: 512 * 1024, count: 500, kind: 'points' },
  { id: 6, cap: 512 * 1024, count: 32, kind: 'track' },
  { id: 7, cap: 2 * 1024 * 1024, count: 32, kind: 'cone' },
];

function invalid() {
  return new Error('invalid_cyclone_data');
}
function text(value, max = 80) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\p{Cc}<>]/u.test(value)
  )
    throw invalid();
  return value.trim();
}
function advisory(value) {
  if (typeof value !== 'string' || !/^\d{1,3}[A-Z]?$/i.test(value))
    throw invalid();
  return value.replace(/^0+(?=\d)/, '').toUpperCase();
}
function number(value, min, max) {
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    !['string', 'number'].includes(typeof value)
  )
    return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
function knotsFromMph(mph) {
  return mph === null ? null : Math.round(mph * 0.868976);
}
const EARLY_ADVISORY_MS = 90 * 60_000;
function iso(value, now) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
  )
    throw invalid();
  const n = Date.parse(value);
  if (
    !Number.isFinite(n) ||
    n > now + EARLY_ADVISORY_MS ||
    now - n > 12 * HOUR ||
    new Date(n).toISOString().replace('.000Z', 'Z') !==
      value.replace('.000Z', 'Z')
  )
    throw invalid();
  return new Date(n).toISOString();
}
function position(coordinates) {
  if (
    !Array.isArray(coordinates) ||
    coordinates.length !== 2 ||
    !coordinates.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
    Math.abs(coordinates[0]) > 180 ||
    Math.abs(coordinates[1]) > 90
  )
    throw invalid();
  return { longitude: coordinates[0], latitude: coordinates[1] };
}
function officialLink(value) {
  if (typeof value !== 'string' || value.length > 256) return null;
  try {
    const url = new URL(value);
    return url.origin === 'https://www.nhc.noaa.gov' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /^\/text\/[A-Z0-9]+\.shtml$/.test(url.pathname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function parseCycloneStatus(payload, now = Date.now()) {
  if (!Array.isArray(payload?.activeStorms) || payload.activeStorms.length > 32)
    throw invalid();
  const seen = new Set();
  return payload.activeStorms.map((raw) => {
    if (
      typeof raw?.id !== 'string' ||
      !/^(?:al|ep|cp)\d{6}$/.test(raw.id) ||
      seen.has(raw.id)
    )
      throw invalid();
    seen.add(raw.id);
    const forecast = raw.forecastAdvisory;
    const issuedAt = iso(forecast?.issuance, now);
    const advisoryNumber = advisory(forecast?.advNum);
    const positionAt = iso(raw.lastUpdate, now);
    return {
      id: raw.id,
      name: text(raw.name),
      classification: text(raw.classification, 16),
      basin: raw.id.slice(0, 2).toUpperCase(),
      position: position([raw.longitudeNumeric, raw.latitudeNumeric]),
      positionAt,
      advisoryNumber,
      issuedAt,
      windKt: number(raw.intensity, 0, 300),
      pressureHpa: number(raw.pressure, 800, 1100),
      movement: {
        directionDegrees: number(raw.movementDir, 0, 360),
        speedKt: knotsFromMph(number(raw.movementSpeed, 0, 200)),
      },
      advisoryUrl: officialLink(forecast.url),
      outlookUrl: raw.id.startsWith('al')
        ? 'https://www.nhc.noaa.gov/gtwo.php?basin=atlc&fdays=7'
        : raw.id.startsWith('cp')
          ? 'https://www.nhc.noaa.gov/gtwo.php?basin=cpac&fdays=7'
          : 'https://www.nhc.noaa.gov/gtwo.php?basin=epac&fdays=7',
      geometryStatus: 'pending',
      geometryAdvisoryNumber: null,
      forecastPoints: [],
      track: null,
      cone: null,
    };
  });
}

function geometry(raw, kind, budget) {
  const types =
    kind === 'points'
      ? ['Point']
      : kind === 'track'
        ? ['LineString', 'MultiLineString']
        : ['Polygon', 'MultiPolygon'];
  if (!types.includes(raw?.type)) throw invalid();
  const point = (value) => {
    position(value);
    if (++budget.count > 25_000) throw invalid();
    return [...value];
  };
  const line = (value, ring = false) => {
    if (
      !Array.isArray(value) ||
      value.length < (ring ? 4 : 2) ||
      value.length > 10_000
    )
      throw invalid();
    const result = value.map(point);
    if (
      ring &&
      (result[0][0] !== result.at(-1)[0] || result[0][1] !== result.at(-1)[1])
    )
      throw invalid();
    return result;
  };
  const list = (value, read) => {
    if (!Array.isArray(value) || !value.length || value.length > 128)
      throw invalid();
    return value.map(read);
  };
  const polygon = (value) => list(value, (ring) => line(ring, true));
  const coordinates =
    raw.type === 'Point'
      ? point(raw.coordinates)
      : raw.type === 'LineString'
        ? line(raw.coordinates)
        : raw.type === 'MultiLineString'
          ? list(raw.coordinates, (part) => line(part))
          : raw.type === 'Polygon'
            ? polygon(raw.coordinates)
            : list(raw.coordinates, polygon);
  return { type: raw.type, coordinates };
}

/** Never relabel earlier GIS geometry with the newer status advisory. */
export function attachCycloneGeometry(storms, collections) {
  const budget = { count: 0 };
  const parsed = LAYERS.map((spec, index) => {
    const payload = collections[index];
    if (
      payload?.type !== 'FeatureCollection' ||
      payload.exceededTransferLimit ||
      !Array.isArray(payload.features) ||
      payload.features.length > spec.count
    )
      throw invalid();
    return payload.features.map((feature) => {
      if (feature?.type !== 'Feature') throw invalid();
      const p = feature.properties;
      const source =
        typeof p?.idp_source === 'string' &&
        p.idp_source.match(
          /^((?:al|ep|cp)\d{6})-(\d{1,3}[a-z]?)_5day_(pts|lin|pgn)$/i,
        );
      if (!source || source[3].toLowerCase() !== ['pts', 'lin', 'pgn'][index])
        throw invalid();
      const adv = advisory(p.advisnum);
      if (adv !== advisory(source[2])) throw invalid();
      return {
        id: source[1].toLowerCase(),
        advisoryNumber: adv,
        geometry: geometry(feature.geometry, spec.kind, budget),
        tauHours: number(p.tau, 0, 168),
        windKt: number(p.maxwind, 0, 300),
        gustKt: number(p.gust, 0, 350),
      };
    });
  });
  return storms.map((storm) => {
    const groups = parsed.map((items) =>
      items.filter(
        (item) =>
          item.id === storm.id && item.advisoryNumber === storm.advisoryNumber,
      ),
    );
    if (groups[1].length > 1 || groups[2].length > 1) throw invalid();
    if (!groups[0].length || groups[1].length !== 1 || groups[2].length !== 1)
      return storm;
    const taus = new Set();
    const forecastPoints = groups[0]
      .map((item) => {
        if (item.tauHours === null || taus.has(item.tauHours)) throw invalid();
        taus.add(item.tauHours);
        return {
          position: position(item.geometry.coordinates),
          tauHours: item.tauHours,
          windKt: item.windKt,
          gustKt: item.gustKt,
        };
      })
      .sort((a, b) => a.tauHours - b.tauHours);
    return {
      ...storm,
      geometryStatus: 'current',
      geometryAdvisoryNumber: storm.advisoryNumber,
      forecastPoints,
      track: groups[1][0].geometry,
      cone: groups[2][0].geometry,
    };
  });
}

async function readBounded(response, cap) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) {
    await response.body?.cancel();
    throw new Error('cyclone_upstream_unavailable');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > cap) throw new Error('cyclone_upstream_unavailable');
  return buffer;
}

async function upstream(url, cap) {
  const response = await strictFetch(url, {
    redirect: 'error',
    headers: {
      Accept: 'application/geo+json,application/json',
      'User-Agent': 'Gods Eye View (public NOAA weather context)',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('cyclone_upstream_unavailable');
  }
  return JSON.parse(new TextDecoder().decode(await readBounded(response, cap)));
}

function createState() {
  return { cache: null, operation: null, attemptedAt: -Infinity };
}

const STATE = createState();

async function refresh(now) {
  let storms = parseCycloneStatus(await upstream(STATUS_URL, 128 * 1024), now);
  if (storms.length) {
    try {
      const results = await Promise.allSettled(
        LAYERS.map(async (spec) => {
          const url = new URL(`${GIS}/${spec.id}/query`);
          url.search = new URLSearchParams({
            where: '1=1',
            outFields:
              spec.kind === 'points'
                ? 'idp_source,advisnum,tau,maxwind,gust'
                : 'idp_source,advisnum',
            outSR: '4326',
            resultRecordCount: String(spec.count),
            geometryPrecision: '4',
            f: 'geojson',
          }).toString();
          return upstream(url.href, spec.cap);
        }),
      );
      if (results.some((result) => result.status === 'rejected'))
        throw invalid();
      storms = attachCycloneGeometry(
        storms,
        results.map((result) => result.value),
      );
    } catch {
      storms = storms.map((storm) => ({
        ...storm,
        geometryStatus: 'unavailable',
      }));
    }
  }
  STATE.cache = { storms, fetchedAt: now };
  return STATE.cache;
}

async function acquire(now) {
  if (STATE.cache && now - STATE.cache.fetchedAt < CACHE_MS) return STATE.cache;
  if (STATE.operation) return STATE.operation;
  if (now - STATE.attemptedAt < 60_000)
    throw Object.assign(new Error('cyclone_retry_later'), { status: 429 });
  STATE.attemptedAt = now;
  STATE.operation = refresh(now).finally(() => {
    STATE.operation = null;
  });
  return STATE.operation;
}

function describe(value, stale = false) {
  return {
    schemaVersion: 1,
    source: 'NOAA NHC / CPHC',
    attribution:
      'NOAA/NWS National Hurricane Center / Central Pacific Hurricane Center',
    coverage: COVERAGE,
    fetchedAt: value?.fetchedAt ?? null,
    stale: stale || !value,
    unavailable: !value,
    reason: !value
      ? 'Cyclone data unavailable'
      : stale
        ? 'Cached cyclone advisory; upstream unavailable'
        : null,
    storms: value?.storms ?? [],
  };
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(status === 429 ? { 'retry-after': '2' } : {}),
    },
  });
}

/** `/api/cyclones` — one official snapshot, no query surface at all. */
export async function handle(request, url) {
  const clean = url.pathname.replace(/\/+$/, '') || '/';
  if (clean !== '/api/cyclones') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return json({ error: 'method_not_allowed' }, 405);
  if (url.search) return json({ error: 'invalid_cyclone_query' }, 400);
  const now = Date.now();
  try {
    return json(describe(await acquire(now)), 200);
  } catch (error) {
    if (error.status === 429) return json({ error: 'cyclone_busy' }, 429);
    const usable =
      STATE.cache &&
      now - STATE.cache.fetchedAt <= 12 * HOUR &&
      STATE.cache.storms.every(
        (storm) => now - Date.parse(storm.issuedAt) <= 12 * HOUR,
      );
    return json(describe(usable ? STATE.cache : null, true), 200);
  }
}

/** Drop the isolate cache; tests start from a cold instance. */
export function resetCycloneState() {
  STATE.cache = null;
  STATE.operation = null;
  STATE.attemptedAt = -Infinity;
}

export const routes = Object.freeze(['/api/cyclones']);

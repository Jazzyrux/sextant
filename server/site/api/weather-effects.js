// Weather effects for one point, from Open-Meteo, served by the Worker.
//
// Published edition of `server/providers/regional/weather-effects.js`: same
// upstream, same query, same normalization and same `status` field
// (ready/cached/stale). A missing observation is never replaced by invented
// conditions: the response is 503 with its reason.

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const CACHE_MS = 5 * 60_000;
const STALE_MS = 30 * 60_000;
const MAX_CACHE = 180;
const TIMEOUT_MS = 12_000;
const VARIABLES =
  'temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility';

function observedNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Same normalization as `src/data/regionalModel.js`. */
export function normalizeRegionalWeather(payload) {
  const current = payload?.current;
  if (!current || observedNumber(current.temperature_2m) == null) return null;
  const observedRaw =
    typeof current.time === 'string' &&
    !/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(current.time)
      ? `${current.time}Z`
      : current.time;
  return {
    observedAt: Number.isNaN(Date.parse(observedRaw))
      ? null
      : new Date(observedRaw).toISOString(),
    temperatureC: observedNumber(current.temperature_2m),
    apparentTemperatureC: observedNumber(current.apparent_temperature),
    precipitationMm: observedNumber(current.precipitation),
    cloudCoverPct: observedNumber(current.cloud_cover),
    windKph: observedNumber(current.wind_speed_10m),
    windDirectionDeg: observedNumber(current.wind_direction_10m),
    visibilityM: observedNumber(current.visibility),
    weatherCode: observedNumber(current.weather_code),
  };
}

function point(searchParams) {
  const read = (name) => {
    const raw = searchParams.get(name);
    if (raw === null || raw.trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const latitude = read('latitude');
  const longitude = read('longitude');
  if (latitude === null || longitude === null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)
    return null;
  return { latitude, longitude };
}

function createState() {
  return { cache: new Map(), inflight: new Map() };
}

const STATE = createState();

function trim() {
  while (STATE.cache.size > MAX_CACHE) {
    const oldest = STATE.cache.keys().next().value;
    if (oldest === undefined) break;
    STATE.cache.delete(oldest);
  }
}

async function fetchRegionalWeather(where) {
  const params = new URLSearchParams({
    latitude: where.latitude.toFixed(5),
    longitude: where.longitude.toFixed(5),
    current: VARIABLES,
    timezone: 'UTC',
  });
  const response = await fetch(`${ENDPOINT}?${params}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Weather observation unavailable');
  }
  const payload = await response.json();
  return normalizeRegionalWeather(payload);
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

/** `/api/weather-effects?latitude=…&longitude=…` */
export async function handle(request, url) {
  if (url.pathname !== '/api/weather-effects') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return json({ error: 'Method Not Allowed' }, 405);
  const where = point(url.searchParams);
  if (!where)
    return json({ error: 'Valid latitude and longitude are required' }, 400);
  const key = `${(Math.round(where.latitude * 10) / 10).toFixed(1)},${(Math.round(where.longitude * 10) / 10).toFixed(1)}`;
  const now = Date.now();
  const cached = STATE.cache.get(key);
  if (cached && now - cached.cachedAt <= CACHE_MS)
    return json({ ...cached.payload, status: 'cached' }, 200, {
      'cache-control': 'public, max-age=60',
      'x-weather-effects': 'HIT',
    });
  let request_ = STATE.inflight.get(key);
  if (!request_) {
    request_ = (async () => {
      const weather = await fetchRegionalWeather(where);
      if (!weather) throw new Error('Weather observation unavailable');
      const payload = {
        status: 'ready',
        retrievedAt: new Date().toISOString(),
        coordinates: where,
        weather,
      };
      STATE.cache.set(key, { payload, cachedAt: Date.now() });
      trim();
      return payload;
    })().finally(() => STATE.inflight.delete(key));
    STATE.inflight.set(key, request_);
  }
  try {
    const payload = await request_;
    return json(payload, 200, {
      'cache-control': 'public, max-age=60',
      'x-weather-effects': 'MISS',
    });
  } catch {
    if (cached && now - cached.cachedAt <= STALE_MS)
      return json({ ...cached.payload, status: 'stale' }, 200, {
        'cache-control': 'no-store',
        'x-weather-effects': 'STALE',
      });
    return json({ error: 'Weather effects are temporarily unavailable' }, 503, {
      'cache-control': 'no-store',
    });
  }
}

/** Drop the isolate cache; tests start from a cold instance. */
export function resetWeatherEffectsState() {
  STATE.cache.clear();
  STATE.inflight.clear();
}

export const routes = Object.freeze(['/api/weather-effects']);

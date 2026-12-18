/* Relais serveur allowlisté pour les sources live sans CORS.
 * Routes : /api/atlas/live/nhc (NHC CurrentStorms) et
 * /api/atlas/live/adsb (adsb.lol, adsb.fi, OpenSky, Planedata — tuile ou monde).
 * Aucune URL arbitraire : seules ces sources et ces paramètres sont acceptés.
 */
const NHC_URL = 'https://www.nhc.noaa.gov/CurrentStorms.json';
const ADSB_LOL_URL = 'https://api.adsb.lol/v2/point';
const ADSB_FI_URL = 'https://opendata.adsb.fi/api/v2/lat';
const OPENSKY_URL = 'https://opensky-network.org/api/states/all';
const PLANEDATA_URL = 'https://planedata.io/api/states/all';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 SextantAtlas/1.0';
const RAD = Math.PI / 180;
const adsbCache = new Map();

export function clearLiveProxyCache() {
  adsbCache.clear();
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function iso(ms) {
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function wrapLon(lon) {
  return ((lon + 540) % 360) - 180;
}

async function fetchJsonUpstream(url, timeoutMs = 12000) {
  let res;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new Error(timedOut ? `délai dépassé (${Math.round(timeoutMs / 1000)} s)` : `injoignable : ${String(error?.message || error).slice(0, 100)}`);
  }
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* corps non JSON */ }
  if (!res.ok) {
    const detail = body?.message || body?.error || text.slice(0, 100).replace(/\s+/g, ' ');
    throw new Error(`HTTP ${res.status}${detail ? ' — ' + detail : ''}`);
  }
  if (!body || typeof body !== 'object') throw new Error('réponse non JSON');
  return body;
}

function normalizeAdsbLol(data, fetchedAt) {
  const rows = Array.isArray(data?.ac) ? data.ac : [];
  const now = Date.parse(fetchedAt);
  const aircraft = [];
  for (const row of rows) {
    const lat = num(row?.lat), lon = num(row?.lon);
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const altFt = num(row.alt_geom) ?? num(row.alt_baro);
    const seen = num(row.seen_pos) ?? num(row.seen);
    aircraft.push({
      icao24: String(row.hex || '').trim(),
      callsign: String(row.flight || '').trim(),
      lat, lon,
      heading: num(row.track) ?? num(row.true_heading) ?? num(row.heading) ?? 0,
      altitudeM: altFt != null ? altFt * 0.3048 : null,
      onGround: row.alt_baro === 'ground' || row.ground === true,
      time: seen != null ? iso(now - seen * 1000) : fetchedAt,
      source: 'adsb.lol',
    });
  }
  return { source: 'adsb.lol', time: fetchedAt, aircraft };
}

function normalizeAdsbFi(data, fetchedAt) {
  const rows = Array.isArray(data?.aircraft) ? data.aircraft : [];
  const now = Date.parse(fetchedAt);
  const aircraft = [];
  for (const row of rows) {
    const lat = num(row?.lat), lon = num(row?.lon);
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const altFt = num(row.alt_geom) ?? num(row.alt_baro);
    const seen = num(row.seen_pos) ?? num(row.seen);
    aircraft.push({
      icao24: String(row.hex || '').trim(),
      callsign: String(row.flight || '').trim(),
      lat, lon,
      heading: num(row.track) ?? num(row.true_heading) ?? num(row.heading) ?? 0,
      altitudeM: altFt != null ? altFt * 0.3048 : null,
      onGround: row.alt_baro === 'ground' || row.ground === true,
      time: seen != null ? iso(now - seen * 1000) : fetchedAt,
      source: 'adsb.fi',
    });
  }
  return { source: 'adsb.fi', time: fetchedAt, aircraft };
}

function normalizeOpenSky(data, fetchedAt, source = 'OpenSky Network') {
  const rows = Array.isArray(data?.states) ? data.states : [];
  const aircraft = [];
  for (const state of rows) {
    if (!Array.isArray(state)) continue;
    const lon = num(state[5]), lat = num(state[6]);
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    if (lat === 0 && lon === 0) continue;
    const timeSec = num(state[3]) ?? num(state[4]);
    aircraft.push({
      icao24: String(state[0] || '').trim(),
      callsign: String(state[1] || '').trim(),
      lat, lon,
      heading: num(state[10]) ?? 0,
      altitudeM: num(state[13]) ?? num(state[7]),
      onGround: state[8] === true,
      time: timeSec != null ? iso(timeSec * 1000) : fetchedAt,
      source,
    });
  }
  const timeSec = num(data?.time);
  return { source, time: timeSec != null ? iso(timeSec * 1000) : fetchedAt, aircraft };
}

function cached(key, ttlMs, load) {
  const hit = adsbCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  return load().then((value) => {
    adsbCache.set(key, { at: Date.now(), value });
    return value;
  });
}

async function adsbPoint(lat, lon, radiusNm) {
  const key = `point:${lat.toFixed(3)},${lon.toFixed(3)},${radiusNm}`;
  return cached(key, 15000, async () => {
    const fetchedAt = new Date().toISOString();
    const attempts = [];
    const trySource = async (source, url, normalize, timeoutMs = 7000) => {
      try {
        const data = await fetchJsonUpstream(url, timeoutMs);
        const normalized = normalize(data, fetchedAt);
        return {
          ok: true, mode: 'point', source: normalized.source, fetchedAt, time: normalized.time,
          count: normalized.aircraft.length, aircraft: normalized.aircraft, radiusNm, attempts,
        };
      } catch (error) {
        attempts.push({ source, error: String(error?.message || error).slice(0, 140) });
        return null;
      }
    };
    const lol = await trySource('adsb.lol', `${ADSB_LOL_URL}/${lat}/${lon}/${radiusNm}`, normalizeAdsbLol);
    if (lol) return lol;
    const fi = await trySource('adsb.fi', `${ADSB_FI_URL}/${lat}/lon/${lon}/dist/${radiusNm}`, normalizeAdsbFi);
    if (fi) return fi;
    const dLat = radiusNm / 60;
    const dLon = radiusNm / (60 * Math.max(0.2, Math.cos(lat * RAD)));
    const lamin = clamp(lat - dLat, -90, 90).toFixed(4);
    const lamax = clamp(lat + dLat, -90, 90).toFixed(4);
    const lomin = clamp(lon - dLon, -180, 180).toFixed(4);
    const lomax = clamp(lon + dLon, -180, 180).toFixed(4);
    const sky = await trySource('OpenSky Network', `${OPENSKY_URL}?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`, normalizeOpenSky);
    if (sky) return sky;
    const plan = await trySource('Planedata', PLANEDATA_URL, (data, at) => normalizeOpenSky(data, at, 'Planedata'));
    if (plan) {
      const maxKm = radiusNm * 1.852;
      const kept = plan.aircraft.filter((ac) => {
        const dLatKm = (ac.lat - lat) * 111.32;
        const dLonKm = (ac.lon - lon) * 111.32 * Math.max(0.2, Math.cos(lat * RAD));
        return Math.hypot(dLatKm, dLonKm) <= maxKm;
      });
      plan.aircraft = kept;
      plan.count = kept.length;
      return plan;
    }
    const error = new Error(`0 source ADS-B joignable (${attempts.map(a => `${a.source} ${a.error}`).join(' ; ')})`);
    error.attempts = attempts;
    throw error;
  });
}

async function adsbGlobal() {
  return cached('global', 300000, async () => {
    const fetchedAt = new Date().toISOString();
    const attempts = [];
    const trySource = async (source, url, normalize, timeoutMs = 10000) => {
      try {
        const data = await fetchJsonUpstream(url, timeoutMs);
        const normalized = normalize(data, fetchedAt);
        return {
          ok: true, mode: 'global', source: normalized.source, fetchedAt, time: normalized.time,
          count: normalized.aircraft.length, aircraft: normalized.aircraft, attempts,
        };
      } catch (error) {
        attempts.push({ source, error: String(error?.message || error).slice(0, 140) });
        return null;
      }
    };
    const sky = await trySource('OpenSky Network', OPENSKY_URL, normalizeOpenSky);
    if (sky) return sky;
    const plan = await trySource('Planedata', PLANEDATA_URL, (data, at) => normalizeOpenSky(data, at, 'Planedata'));
    if (plan) return plan;
    const failure = new Error(`0 source ADS-B mondiale joignable (${attempts.map(a => `${a.source} ${a.error}`).join(' ; ')})`);
    failure.attempts = attempts;
    throw failure;
  });
}

async function handleAdsb(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'methode_refusee', reason: 'GET ou HEAD seulement' });
  }
  const mode = url.searchParams.get('mode') || 'point';
  const readAt = new Date().toISOString();
  try {
    let body;
    if (mode === 'global') {
      body = await adsbGlobal();
    } else if (mode === 'point') {
      let lat = url.searchParams.get('lat') != null ? Number(url.searchParams.get('lat')) : NaN;
      let lon = url.searchParams.get('lon') != null ? Number(url.searchParams.get('lon')) : NaN;
      let radiusNm = Number(url.searchParams.get('radiusNm') || 250);
      const bboxRaw = url.searchParams.get('bbox');
      if (bboxRaw && (!Number.isFinite(lat) || !Number.isFinite(lon))) {
        const parts = bboxRaw.split(',').map(Number);
        if (parts.length === 4 && parts.every(Number.isFinite)) {
          const [west, south, east, north] = parts;
          if (west >= -180 && east <= 180 && south >= -90 && north <= 90 && west < east && south < north) {
            lat = (south + north) / 2;
            lon = (west + east) / 2;
            const dLatKm = (north - south) / 2 * 111.32;
            const dLonKm = (east - west) / 2 * 111.32 * Math.max(0.2, Math.cos(lat * RAD));
            radiusNm = clamp(Math.ceil(Math.hypot(dLatKm, dLonKm) / 1.852), 1, 250);
          }
        }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(radiusNm) || radiusNm < 1 || radiusNm > 250) {
        return json(400, { ok: false, error: 'parametres_invalides', reason: 'lat, lon et radiusNm (1 à 250 NM) requis, ou bbox=ouest,sud,est,nord', readAt });
      }
      body = await adsbPoint(lat, lon, radiusNm);
    } else {
      return json(400, { ok: false, error: 'mode_invalide', reason: 'mode=global ou mode=point', readAt });
    }
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return json(502, {
      ok: false, error: 'adsb_indisponible', reason: String(error?.message || error).slice(0, 220),
      source: 'adsb.lol · adsb.fi · OpenSky · Planedata', readAt, attempts: error?.attempts || [],
    });
  }
}

async function handleNhc(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'methode_refusee', reason: 'GET ou HEAD seulement' });
  }
  const readAt = new Date().toISOString();
  let upstream;
  try {
    upstream = await fetch(NHC_URL, {
      headers: { Accept: 'application/json', 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return json(timedOut ? 504 : 502, {
      ok: false,
      error: timedOut ? 'amont_delai' : 'amont_injoignable',
      reason: timedOut ? 'délai dépassé après 12 s — NHC sans réponse' : `NHC injoignable : ${String(error?.message || error).slice(0, 120)}`,
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  if (!upstream.ok) {
    await upstream.body?.cancel?.().catch?.(() => {});
    return json(502, {
      ok: false,
      error: 'amont_http',
      status: upstream.status,
      reason: `NHC HTTP ${upstream.status}`,
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  let data;
  try {
    data = await upstream.json();
  } catch {
    return json(502, {
      ok: false,
      error: 'reponse_non_json',
      reason: 'réponse NHC non JSON',
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.activeStorms)) {
    return json(502, {
      ok: false,
      error: 'reponse_invalide',
      reason: 'réponse NHC sans liste activeStorms',
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  const body = {
    ok: true,
    fetchedAt: readAt,
    source: 'NOAA/NWS NHC & CPHC — CurrentStorms.json',
    activeStorms: data.activeStorms,
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function liveProxy(request, env, url) {
  if (url.pathname === '/api/atlas/live/nhc') return handleNhc(request);
  if (url.pathname === '/api/atlas/live/adsb') return handleAdsb(request, url);
  return null;
}

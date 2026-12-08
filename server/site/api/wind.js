// Global 10 m wind field for the published edition.
//
// The local server reads GFS/IFS GRIB messages and decodes them with ecCodes,
// a 39 MB WASM build that a Worker cannot carry. This proxy therefore reads the
// same two models through Open-Meteo's public GFS and ECMWF endpoints, sampled
// on a 10° grid, and serves the exact manifest and binary grid the front
// already parses (`src/layers/wind/source.js`): `u`, `v`, and optionally the
// temperature or pressure scalar, as little-endian Float32 arrays.
//
// What is real here: positions, values, units and levels come from the upstream
// response. What differs from the Node provider is resolution (10° instead of
// 1°) and the absence of a model cycle — Open-Meteo publishes the latest run
// without naming it, so the manifest omits `cycle` rather than inventing one.
// When upstream fails, the manifest is `unavailable` with its reason; no field
// is ever zero-filled.

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MODELS = Object.freeze({
  gfs: 'gfs_seamless',
  ifs: 'ecmwf_ifs025',
});
const OVERLAYS = Object.freeze({
  none: null,
  temperature: Object.freeze({
    kind: 'temperature',
    units: '°C',
    level: '2 m above ground',
    variable: 'temperature_2m',
  }),
  pressure: Object.freeze({
    kind: 'pressure',
    units: 'hPa',
    level: 'mean sea level',
    variable: 'pressure_msl',
  }),
});
const SCALAR_UNAVAILABLE = Object.freeze({
  temperature: 'Temperature field unavailable',
  pressure: 'Mean sea level pressure field unavailable',
});
const UPSTREAM_UNAVAILABLE = 'Wind upstream unavailable';

// One grid point per 10°: nx * dx = 360 exactly, which the front checks.
const GRID = Object.freeze({
  nx: 36,
  ny: 19,
  lo1: -180,
  la1: 90,
  dx: 10,
  dy: 10,
});
const POINTS = GRID.nx * GRID.ny;
const CHUNK = 100;
const TTL_MS = 1_800_000;
const TIMEOUT_MS = 25_000;
const LEVEL = '10 m above ground';
const UNITS = 'm/s';

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function unavailableManifest(model, overlay) {
  return {
    model,
    schemaVersion: 1,
    ...(overlay === 'none' ? {} : { overlay }),
    unavailable: true,
    stale: true,
    reason: UPSTREAM_UNAVAILABLE,
  };
}

const POINT_ORDER = Object.freeze(
  Array.from({ length: POINTS }, (_, index) => ({
    latitude: GRID.la1 - Math.floor(index / GRID.nx) * GRID.dy,
    longitude: GRID.lo1 + (index % GRID.nx) * GRID.dx,
  })),
);

/** One POST per chunk: Open-Meteo rejects a URI with every coordinate in it. */
async function readChunk(model, variables, points) {
  const body = {
    latitude: points.map((point) => point.latitude),
    longitude: points.map((point) => point.longitude),
    current: points.map(() => variables.join(',')),
    wind_speed_unit: 'ms',
    timezone: points.map(() => 'UTC'),
    models: MODELS[model],
  };
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(UPSTREAM_UNAVAILABLE);
  }
  const payload = await response.json();
  const list = Array.isArray(payload) ? payload : [payload];
  if (list.length !== points.length) throw new Error(UPSTREAM_UNAVAILABLE);
  return list.map((entry) => entry?.current ?? null);
}

async function readField(model, variables) {
  const chunks = [];
  for (let start = 0; start < POINTS; start += CHUNK)
    chunks.push(POINT_ORDER.slice(start, start + CHUNK));
  const results = [];
  for (let index = 0; index < chunks.length; index += 4) {
    const batch = await Promise.all(
      chunks
        .slice(index, index + 4)
        .map((points) => readChunk(model, variables, points)),
    );
    for (const part of batch) results.push(...part);
  }
  return results;
}

function finiteOrThrow(value) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) throw new Error(UPSTREAM_UNAVAILABLE);
  return number;
}

function buildGrid(rows, variables, { withScalar }) {
  const count = POINTS;
  const u = new Float32Array(count);
  const v = new Float32Array(count);
  const scalar = withScalar ? new Float32Array(count) : null;
  for (let index = 0; index < count; index++) {
    const row = rows[index];
    if (!row) throw new Error(UPSTREAM_UNAVAILABLE);
    const speed = finiteOrThrow(row.wind_speed_10m);
    const direction = finiteOrThrow(row.wind_direction_10m);
    const radians = (direction * Math.PI) / 180;
    // Meteorological direction is where the wind comes from.
    u[index] = -speed * Math.sin(radians);
    v[index] = -speed * Math.cos(radians);
    if (scalar) scalar[index] = finiteOrThrow(row[variables.scalar]);
  }
  return { u, v, scalar };
}

function createState() {
  return { caches: new Map() };
}

const STATE = createState();

async function load(model, overlay, now) {
  const spec = OVERLAYS[overlay];
  const variables = ['wind_speed_10m', 'wind_direction_10m'];
  if (spec) variables.push(spec.variable);
  const rows = await readField(model, variables);
  const grid = buildGrid(
    rows,
    { scalar: spec?.variable },
    {
      withScalar: Boolean(spec),
    },
  );
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
    .replace('T', '')
    .replace('Z', '');
  const id = `${model}-snapshot-${stamp}-${GRID.dx}`;
  const query = `model=${model}${overlay === 'none' ? '' : `&overlay=${overlay}`}`;
  const manifest = {
    schemaVersion: 1,
    model,
    ...(spec
      ? {
          overlay,
          scalar: { kind: spec.kind, units: spec.units, level: spec.level },
        }
      : {}),
    fetchedAt: now,
    level: LEVEL,
    units: UNITS,
    grid: { ...GRID },
    stale: false,
    unavailable: false,
    reason: null,
    gridUrl: `/api/wind/grid/${id}.bin?${query}`,
  };
  const key = `${model}:${overlay}`;
  const previous = STATE.caches.get(key);
  const grids = previous?.grids ?? new Map();
  grids.set(id, grid);
  while (grids.size > 2) grids.delete(grids.keys().next().value);
  STATE.caches.set(key, { id, manifest, grids, fetchedAt: now });
  return manifest;
}

async function manifestFor(model, overlay, now) {
  const key = `${model}:${overlay}`;
  const cached = STATE.caches.get(key);
  if (cached && now - cached.fetchedAt < TTL_MS) return cached.manifest;
  try {
    return await load(model, overlay, now);
  } catch {
    if (cached) {
      const stale = {
        ...cached.manifest,
        stale: true,
        reason: UPSTREAM_UNAVAILABLE,
      };
      STATE.caches.set(key, { ...cached, manifest: stale });
      return stale;
    }
    return unavailableManifest(model, overlay);
  }
}

function binaryFor(id) {
  for (const entry of STATE.caches.values()) {
    const grid = entry.grids.get(id);
    if (!grid) continue;
    const parts = [grid.u, grid.v, ...(grid.scalar ? [grid.scalar] : [])];
    const bytes = new Uint8Array(
      parts.reduce((total, part) => total + part.byteLength, 0),
    );
    let offset = 0;
    for (const part of parts) {
      bytes.set(
        new Uint8Array(part.buffer, part.byteOffset, part.byteLength),
        offset,
      );
      offset += part.byteLength;
    }
    return bytes;
  }
  return null;
}

/** `/api/wind`, `/api/wind/manifest`, `/api/wind/status`, `/api/wind/grid/<id>.bin`. */
export async function handle(request, url) {
  if (url.pathname !== '/api/wind' && !url.pathname.startsWith('/api/wind/'))
    return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return json({ error: 'method_not_allowed' }, 405);
  const pathname = url.pathname.slice('/api/wind'.length) || '/';
  const model = url.searchParams.get('model') || 'gfs';
  const overlay = url.searchParams.get('overlay') || 'none';
  if (!Object.hasOwn(MODELS, model))
    return json({ error: 'unknown_model' }, 400);
  if (!Object.hasOwn(OVERLAYS, overlay))
    return json({ error: 'unknown_overlay' }, 400);
  if (pathname.startsWith('/grid/')) {
    if (!pathname.endsWith('.bin')) return json({ error: 'not_found' }, 404);
    const id = pathname.slice('/grid/'.length, -'.bin'.length);
    const bytes = binaryFor(id);
    if (!bytes) return json({ error: 'unknown_grid' }, 404);
    return new Response(request.method === 'HEAD' ? null : bytes, {
      status: 200,
      headers: {
        'content-type': 'application/octet-stream',
        'cache-control': 'public, max-age=1800, immutable',
        'content-length': String(bytes.length),
      },
    });
  }
  if (!['/', '/manifest', '/status'].includes(pathname))
    return json({ error: 'not_found' }, 404);
  const manifest = await manifestFor(model, overlay, Date.now());
  if (pathname === '/status') {
    const status = { ...manifest };
    delete status.gridUrl;
    return json(status, 200);
  }
  return json(manifest, 200);
}

/** Drop the isolate cache; tests start from a cold instance. */
export function resetWindState() {
  STATE.caches.clear();
}

export const routes = Object.freeze(['/api/wind', '/api/wind/*']);
export { GRID, SCALAR_UNAVAILABLE };

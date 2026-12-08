import { strictFetch } from './fetch.js';
// NOAA nowCOAST observed imagery, served from a Worker.
//
// This is the published edition of `server/providers/weather.js`: same
// products, same WMS upstream, same manifest shape, same validation errors.
// The Node provider owns a disk-less memory cache and a request pump; here the
// isolate owns them instead, so the contract the front reads is unchanged.
//
// Only observed imagery is exposed: the products below are the ones NOAA
// publishes openly, with their real coverage and attribution. Nothing is
// synthesized when upstream is down — the manifest then says `unavailable`
// with its reason, exactly as the local server does.

const BASE = 'https://nowcoast.noaa.gov/geoserver/observations/';
// nowCOAST answers 403 to requests without a User-Agent, and the Workers
// runtime sends none by default: every upstream call names itself. Sans cet
// en-tête, l'amont renvoie 403 et le manifeste publié restait vide.
const UPSTREAM_HEADERS = Object.freeze({
  'User-Agent':
    'Sextant/1.0 (+https://sextant-coquille-shadcn-aqxnoc.freebuff.site)',
});
const HOUR = 3600_000;

const PRODUCTS = Object.freeze({
  lightning: Object.freeze({
    service: 'lightning_detection',
    layer: 'ldn_lightning_strike_density',
    style: 'lightning_density',
    title: 'Lightning density · 15 min',
    coverage:
      'Pacific and Americas: 110°E across the dateline to 0°, 25°S–80°N; not global coverage.',
    description:
      'Observed 15-minute lightning strike density on an approximately 8 km grid, scaled as strikes/km²/min ×10³. Ground-network density, not individual GLM flashes.',
    attribution: 'NOAA/NWS nowCOAST; derived from Vaisala NLDN/GLD360',
    metadataTtlMs: 600_000,
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
  radar: Object.freeze({
    service: 'weather_radar',
    layer: 'conus_base_reflectivity_mosaic',
    style: 'weather_radar_base_reflectivity',
    title: 'CONUS radar reflectivity',
    coverage:
      'Contiguous United States; gaps do not establish absence of precipitation.',
    description:
      'Observed MRMS radar base reflectivity (dBZ), approximately 1 km and 4-minute updates; not a rainfall forecast.',
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
  clouds: Object.freeze({
    service: 'satellite',
    layer: 'global_longwave_imagery_mosaic',
    style: 'reflectance',
    title: 'Global satellite infrared',
    coverage:
      'Global mosaic with incomplete polar coverage; nominal coverage 60°S–60°N.',
    description:
      'Longwave infrared cloud and land/sea temperature patterns, approximately 3 km; hourly updates with 2–3 hour source latency. Not a cloud-only mask.',
    image: Object.freeze({ width: 2048, height: 1024 }),
  }),
  'clouds-regional': Object.freeze({
    service: 'satellite',
    layer: 'goes_longwave_imagery',
    style: 'goes-lir',
    title: 'GOES regional satellite infrared',
    coverage:
      'GOES East/West regional North American coverage; not a global image.',
    description:
      'GOES-19/18 longwave infrared Band 14 cloud and surface temperature patterns, approximately 2 km and 5-minute updates. Not a cloud-only mask.',
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
});

const IMAGE_SIZES = Object.freeze(['1024x512', '2048x1024', '4096x2048']);
const DETAIL_IMAGE = Object.freeze({ width: 4096, height: 2048 });
const BBOX_STEP = 0.25;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_TILE_BYTES = 16 * 1024 * 1024;
const TIMEOUT_MS = 12_000;

const PNG_SIGNATURE = Object.freeze([137, 80, 78, 71, 13, 10, 26, 10]);

function failure(code, status = 503) {
  return Object.assign(new Error(code), { code, status });
}

function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(status === 429 ? { 'retry-after': '2' } : {}),
      ...extraHeaders,
    },
  });
}

function observationTime(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  )
    return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const canonical = date.toISOString();
  return canonical.replace('.000Z', 'Z') === value.replace('.000Z', 'Z')
    ? canonical
    : null;
}

/** Read the named leaf from bounded capabilities without resolving XML entities. */
export function parseWeatherCapabilities(xml, product, nowMs = Date.now()) {
  const spec = PRODUCTS[product];
  if (
    !spec ||
    typeof xml !== 'string' ||
    xml.length > 512 * 1024 ||
    /<!DOCTYPE|<!ENTITY/i.test(xml)
  )
    throw failure('invalid_weather_metadata');
  const stack = [];
  let leaf = null;
  let tags = 0;
  for (const match of xml.matchAll(/<\/?(?:[\w.-]+:)?Layer\b[^>]*>/g)) {
    if (++tags > 2048) throw failure('invalid_weather_metadata');
    if (!match[0].startsWith('</')) {
      if (stack.length) stack.at(-1).nested = true;
      if (stack.length >= 16 || match[0].endsWith('/>'))
        throw failure('invalid_weather_metadata');
      stack.push({ start: match.index + match[0].length, nested: false });
    } else {
      const opened = stack.pop();
      if (!opened) throw failure('invalid_weather_metadata');
      if (opened.nested) continue;
      const candidate = xml.slice(opened.start, match.index);
      const name = candidate
        .match(/<(?:[\w.-]+:)?Name\s*>([^<]+)<\/(?:[\w.-]+:)?Name>/)?.[1]
        ?.trim();
      if (name === spec.layer) {
        if (leaf !== null) throw failure('invalid_weather_metadata');
        leaf = candidate;
      }
    }
  }
  if (stack.length || !leaf) throw failure('invalid_weather_metadata');
  const box = leaf.match(
    /<(?:[\w.-]+:)?EX_GeographicBoundingBox\s*>([\s\S]*?)<\/(?:[\w.-]+:)?EX_GeographicBoundingBox>/,
  )?.[1];
  const bounds = {};
  for (const [key, tag] of Object.entries({
    west: 'westBoundLongitude',
    south: 'southBoundLatitude',
    east: 'eastBoundLongitude',
    north: 'northBoundLatitude',
  })) {
    const value = box
      ?.match(
        new RegExp(`<(?:[\\w.-]+:)?${tag}\\s*>([^<]+)</(?:[\\w.-]+:)?${tag}>`),
      )?.[1]
      ?.trim();
    bounds[key] = value ? Number(value) : NaN;
  }
  if (
    !Object.values(bounds).every(Number.isFinite) ||
    bounds.west < -180 ||
    bounds.east > 180 ||
    bounds.south < -90 ||
    bounds.north > 90 ||
    bounds.west >= bounds.east ||
    bounds.south >= bounds.north
  )
    throw failure('invalid_weather_metadata');
  const dimensions = [
    ...leaf.matchAll(
      /<(?:[\w.-]+:)?Dimension\b([^>]*)>([^<]*)<\/(?:[\w.-]+:)?Dimension>/g,
    ),
  ].filter((entry) => /\bname\s*=\s*["']time["']/.test(entry[1]));
  if (
    dimensions.length !== 1 ||
    !/\bunits\s*=\s*["']ISO8601["']/.test(dimensions[0][1])
  )
    throw failure('invalid_weather_metadata');
  const raw = dimensions[0][2].trim().split(',');
  if (!raw.length || raw.length > 512)
    throw failure('invalid_weather_metadata');
  const times = raw.map((value) => observationTime(value.trim()));
  if (times.some((value) => !value || Date.parse(value) > nowMs + 5 * 60_000))
    throw failure('invalid_weather_metadata');
  const defaultTime = observationTime(
    dimensions[0][1].match(/\bdefault\s*=\s*["']([^"']+)["']/)?.[1],
  );
  if (!defaultTime || !times.includes(defaultTime))
    throw failure('invalid_weather_metadata');
  const recent = [...new Set(times)]
    .filter((value) => nowMs - Date.parse(value) <= 24 * HOUR)
    .sort()
    .slice(-26);
  if (!recent.length) throw failure('weather_observations_expired');
  return { bounds, times: recent.slice(-13), allowedTimes: recent };
}

/** A detail window `west,south,east,north` in degrees, rounded to 0.25°. */
export function weatherImageBbox(value) {
  if (value === null) return null;
  const parts = value.split(',');
  if (
    parts.length !== 4 ||
    parts.some((part) => !/^-?\d{1,3}(?:\.\d{1,6})?$/.test(part))
  )
    throw failure('invalid_weather_bbox', 400);
  const [west, south, east, north] = parts.map(
    (part) => Math.round(Number(part) / BBOX_STEP) * BBOX_STEP + 0,
  );
  if (
    west < -180 ||
    east > 180 ||
    south < -90 ||
    north > 90 ||
    west >= east ||
    south >= north ||
    Math.abs((east - west) / (north - south) / 2 - 1) > 0.01
  )
    throw failure('invalid_weather_bbox', 400);
  return [west, south, east, north];
}

/** GeographicTilingScheme's two longitude tiles and one latitude tile at level zero. */
export function weatherTileBounds(z, x, y) {
  if (
    ![z, x, y].every(Number.isInteger) ||
    z < 0 ||
    z > 6 ||
    x < 0 ||
    y < 0 ||
    x >= 2 ** (z + 1) ||
    y >= 2 ** z
  )
    throw failure('invalid_weather_tile', 400);
  const span = 180 / 2 ** z;
  return [
    -180 + x * span,
    90 - (y + 1) * span,
    -180 + (x + 1) * span,
    90 - y * span,
  ];
}

function validatePng(buffer, width, height) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 33) throw failure('invalid_weather_image');
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte))
    throw failure('invalid_weather_image');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13) throw failure('invalid_weather_image');
  const tag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (tag !== 'IHDR') throw failure('invalid_weather_image');
  if (view.getUint32(16) !== width || view.getUint32(20) !== height)
    throw failure('invalid_weather_image');
  return bytes;
}

async function readBounded(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw failure('weather_upstream_unavailable');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes)
    throw failure('weather_upstream_unavailable');
  return buffer;
}

/**
 * Isolate-scoped cache and single-flight table. A Worker instance serves many
 * requests; a cold instance simply refetches, which the upstream TTL tolerates.
 */
function createWeatherState() {
  const metadata = new Map();
  const attempts = new Map();
  const lastError = new Map();
  const operations = new Map();
  const tiles = new Map();
  const tileFailures = new Map();
  let tileBytes = 0;
  return {
    metadata,
    attempts,
    lastError,
    operations,
    tiles,
    tileFailures,
    get tileBytes() {
      return tileBytes;
    },
    set tileBytes(value) {
      tileBytes = value;
    },
  };
}

const STATE = createWeatherState();

async function upstreamText(url) {
  const response = await strictFetch(url, {
    redirect: 'error',
    headers: { Accept: 'application/xml,text/xml', ...UPSTREAM_HEADERS },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    // La raison publiée nomme le statut amont, pas seulement « indisponible ».
    const denied = failure('weather_upstream_unavailable');
    denied.detail = `HTTP ${response.status}`;
    await response.body?.cancel();
    throw denied;
  }
  const buffer = await readBounded(response, 512 * 1024);
  return new TextDecoder().decode(buffer);
}

async function upstreamImage(url, shape) {
  const response = await strictFetch(url, {
    redirect: 'error',
    headers: { Accept: 'image/png', ...UPSTREAM_HEADERS },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (
    !response.ok ||
    !/^image\/png(?:;|$)/i.test(response.headers.get('content-type') || '')
  ) {
    await response.body?.cancel();
    throw failure('weather_upstream_unavailable');
  }
  return validatePng(
    await readBounded(response, shape.maxBytes),
    shape.width,
    shape.height,
  );
}

function shared(key, work) {
  const existing = STATE.operations.get(key);
  if (existing) return existing;
  const operation = work().finally(() => {
    if (STATE.operations.get(key) === operation) STATE.operations.delete(key);
  });
  STATE.operations.set(key, operation);
  return operation;
}

async function getMetadata(product, now) {
  const spec = PRODUCTS[product];
  const cached = STATE.metadata.get(product);
  if (cached && now - cached.fetchedAt < (spec.metadataTtlMs ?? 120_000))
    return { ...cached, stale: false };
  try {
    if (now - (STATE.attempts.get(product) ?? -Infinity) < 30_000)
      throw failure('weather_upstream_unavailable');
    STATE.attempts.set(product, now);
    const url = `${BASE}${spec.service}/ows?service=WMS&version=1.3.0&request=GetCapabilities`;
    const xml = await shared(`metadata:${spec.service}`, () =>
      upstreamText(url),
    );
    const value = {
      ...parseWeatherCapabilities(xml, product, now),
      fetchedAt: now,
    };
    STATE.metadata.set(product, value);
    return { ...value, stale: false };
  } catch (error) {
    if (error.status === 429) throw error;
    if (cached && now - cached.fetchedAt <= HOUR)
      return { ...cached, stale: true };
    // La raison nomme la panne réelle (réseau, statut, parse), pour que le
    // manifeste publié ne dise pas seulement « indisponible ».
    const detail =
      error?.detail ||
      error?.cause?.code ||
      error?.cause?.message ||
      error?.message ||
      error?.code ||
      'unknown';
    STATE.lastError.set(product, String(detail).slice(0, 120));
    throw failure('weather_metadata_unavailable');
  }
}

function rememberTile(key, bytes, now) {
  if (STATE.tiles.has(key))
    STATE.tileBytes -= STATE.tiles.get(key).bytes.length;
  STATE.tiles.delete(key);
  while (
    STATE.tiles.size >= 128 ||
    STATE.tileBytes + bytes.length > MAX_TILE_BYTES
  ) {
    const oldest = STATE.tiles.keys().next().value;
    if (oldest === undefined) break;
    STATE.tileBytes -= STATE.tiles.get(oldest).bytes.length;
    STATE.tiles.delete(oldest);
  }
  STATE.tiles.set(key, { bytes, at: now });
  STATE.tileBytes += bytes.length;
}

function describe(product, value) {
  const spec = PRODUCTS[product];
  const time = value?.times.at(-1) ?? null;
  return {
    schemaVersion: 1,
    product,
    title: spec.title,
    coverage: spec.coverage,
    description: spec.description,
    source: 'NOAA nowCOAST',
    attribution: spec.attribution ?? 'NOAA/NWS/NESDIS nowCOAST',
    bounds: value?.bounds ?? null,
    times: value?.times ?? [],
    latest: time,
    time,
    observedAt: time,
    fetchedAt: value?.fetchedAt ?? null,
    stale: value?.stale ?? true,
    unavailable: !value,
    reason: !value
      ? `Weather imagery unavailable (${STATE.lastError.get(product) ?? 'unknown'})`
      : value.stale
        ? 'Cached weather metadata; upstream unavailable'
        : null,
    tileSize: 256,
    maxLevel: 6,
    tilingScheme: 'geographic',
    tileTemplate: time
      ? `/api/weather/tile?product=${product}&time=${encodeURIComponent(time)}&z={z}&x={x}&y={y}`
      : null,
    imageUrl: time
      ? `/api/weather/image?product=${product}&time=${encodeURIComponent(time)}`
      : null,
    imageSize: { ...spec.image },
  };
}

function allowedFor(pathname) {
  if (pathname === '/manifest') return ['product'];
  if (pathname === '/image') return ['product', 'time', 'size', 'bbox'];
  return ['product', 'time', 'z', 'x', 'y', 'size'];
}

/** One request against the observed-imagery surface. */
export async function handle(request, url) {
  if (
    url.pathname !== '/api/weather' &&
    !url.pathname.startsWith('/api/weather/')
  )
    return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return json({ error: 'method_not_allowed' }, 405);
  const pathname = url.pathname.slice('/api/weather'.length) || '/';
  if (!['/manifest', '/tile', '/image'].includes(pathname))
    return json({ error: 'not_found' }, 404);
  const allowed = allowedFor(pathname);
  if (
    url.search.length > 512 ||
    [...url.searchParams.keys()].some(
      (key) =>
        !allowed.includes(key) || url.searchParams.getAll(key).length !== 1,
    )
  )
    return json({ error: 'invalid_weather_query' }, 400);
  const now = Date.now();
  try {
    const product = url.searchParams.get('product');
    if (!product || !Object.hasOwn(PRODUCTS, product))
      return json({ error: 'unknown_weather_product' }, 400);
    const wholeImage = pathname === '/image';
    const detailBox = wholeImage
      ? weatherImageBbox(url.searchParams.get('bbox'))
      : null;
    const largest = detailBox ? DETAIL_IMAGE : PRODUCTS[product].image;
    const size =
      url.searchParams.get('size') ??
      (wholeImage ? `${largest.width}x${largest.height}` : '256');
    if (
      wholeImage
        ? !IMAGE_SIZES.includes(size) ||
          Number.parseInt(size, 10) > largest.width
        : !['256', '512', '1024'].includes(size)
    )
      throw failure(
        wholeImage ? 'invalid_weather_image_size' : 'invalid_weather_tile_size',
        400,
      );
    if (pathname === '/manifest') {
      try {
        const value = await getMetadata(product, now);
        return json(describe(product, value), 200);
      } catch (error) {
        if (error.status === 429) throw error;
        return json(describe(product, null), 200);
      }
    }
    const coords = wholeImage
      ? null
      : ['z', 'x', 'y'].map((key) => url.searchParams.get(key));
    if (coords?.some((value) => !/^(?:0|[1-9]\d{0,2})$/.test(value ?? '')))
      throw failure('invalid_weather_tile', 400);
    const tileBounds = coords ? weatherTileBounds(...coords.map(Number)) : null;
    const time = url.searchParams.get('time');
    if (!time || observationTime(time) !== time)
      throw failure('invalid_weather_time', 400);
    const value = await getMetadata(product, now);
    if (
      !value.allowedTimes.includes(time) ||
      now - Date.parse(time) > 24 * HOUR
    )
      throw failure('unknown_weather_time', 400);
    if (
      detailBox &&
      (detailBox[0] < value.bounds.west ||
        detailBox[1] < value.bounds.south ||
        detailBox[2] > value.bounds.east ||
        detailBox[3] > value.bounds.north)
    )
      throw failure('invalid_weather_bbox', 400);
    const bbox =
      detailBox ??
      (wholeImage
        ? [
            value.bounds.west,
            value.bounds.south,
            value.bounds.east,
            value.bounds.north,
          ]
        : tileBounds);
    const [width, height] = wholeImage
      ? size.split('x').map(Number)
      : [Number(size), Number(size)];
    const imageShape = {
      width,
      height,
      maxBytes: wholeImage
        ? MAX_IMAGE_BYTES
        : Math.max(1024 * 1024, width ** 2 * 4 + 65_536),
    };
    const key = `${product}:${time}:${wholeImage ? `image:${size}:${bbox.join(',')}` : `tile:${size}:${coords.join('/')}`}`;
    const cachedTile = STATE.tiles.get(key);
    let bytes = null;
    if (cachedTile && now - cachedTile.at <= 24 * HOUR) {
      STATE.tiles.delete(key);
      STATE.tiles.set(key, cachedTile);
      bytes = cachedTile.bytes;
    } else {
      if (value.stale) throw failure('weather_metadata_stale');
      if (now - (STATE.tileFailures.get(key) ?? -Infinity) < 30_000)
        throw failure('weather_upstream_unavailable');
      const spec = PRODUCTS[product];
      const upstreamUrl = new URL(`${BASE}${spec.service}/ows`);
      upstreamUrl.search = new URLSearchParams({
        service: 'WMS',
        version: '1.1.1',
        request: 'GetMap',
        layers: spec.layer,
        styles: spec.style,
        srs: 'EPSG:4326',
        bbox: bbox.join(','),
        width: String(width),
        height: String(height),
        format: 'image/png',
        transparent: 'true',
        time,
      }).toString();
      try {
        bytes = await shared(`image:${key}`, () =>
          upstreamImage(upstreamUrl.href, imageShape),
        );
        rememberTile(key, bytes, now);
      } catch (error) {
        if (error.status !== 429) {
          STATE.tileFailures.delete(key);
          STATE.tileFailures.set(key, now);
          while (STATE.tileFailures.size > 128)
            STATE.tileFailures.delete(STATE.tileFailures.keys().next().value);
        }
        throw error;
      }
    }
    return new Response(request.method === 'HEAD' ? null : bytes, {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=86400, immutable',
        'x-content-type-options': 'nosniff',
        'content-length': String(bytes.length),
      },
    });
  } catch (error) {
    if (error.status === 400 || error.status === 429)
      return json({ error: error.code }, error.status);
    return json({ error: 'weather_upstream_unavailable' }, 503);
  }
}

/** Drop the isolate caches; tests start from a cold instance. */
export function resetWeatherState() {
  STATE.metadata.clear();
  STATE.attempts.clear();
  STATE.operations.clear();
  STATE.tiles.clear();
  STATE.tileFailures.clear();
  STATE.tileBytes = 0;
}

export const routes = Object.freeze(['/api/weather', '/api/weather/*']);

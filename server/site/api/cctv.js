// CCTV on the published Worker.
//
// The Node provider discovers cameras from a dozen live directories and
// re-renders the selected view server-side. A Worker cannot do either, so this
// handler serves what it really can without a secret:
//
//  - the registered image-backed catalogs that ship in `config/` (Tallinn,
//    the World pack of MLIT river and TripCheck Oregon cameras, Warendorf,
//    Giroc), filtered exactly as `server/providers/cctv/worldCameras.js`
//    filters them: same id prefixes, same bounds, same filename policies;
//  - their frames and media, relayed from the registered URL with redirects
//    refused, the content type whitelisted and the body capped;
//  - per-camera health for the relays this isolate has actually served.
//
// A camera whose feed is video (HLS/MP4) is still listed — it is a real
// camera — but its media answers 415 with that reason instead of a still that
// would pretend to be a live stream.
import tallinn from '../../../config/cctv_sources.tallinn.json' with { type: 'json' };
import world from '../../../config/cctv_sources.world-image-cameras.json' with { type: 'json' };
import warendorf from '../../../config/cctv_sources.warendorf.json' with { type: 'json' };
import romania from '../../../config/cctv_sources.romania.json' with { type: 'json' };

const PREFIX = '/api/cctv';
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;
const RASTER_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
]);

/** The World pack keeps only these two networks, on their own origins. */
const WORLD_POLICIES = Object.freeze({
  'tripcheck-odot': {
    idPrefix: 'world-or-',
    origin: 'tripcheck.com',
    bounds: [41, 47, -125, -116],
    filename: /^\/roadcams\/cams\/[^/]+\.jpe?g$/i,
    frameRefreshMs: 300000,
  },
  'mlit-river': {
    idPrefix: 'world-jp-river-',
    origin: 'cam.river.go.jp',
    bounds: [24, 46, 122, 154],
    filename: /^\/cam\/now\/\d+\.jpg$/i,
    frameRefreshMs: 600000,
  },
});

function feedTypeOf(value) {
  const kind = String(value || 'image').toLowerCase();
  return ['image', 'hls', 'mp4', 'mjpeg', 'webm'].includes(kind)
    ? kind
    : 'image';
}

function inBounds(lat, lon, [minLat, maxLat, minLon, maxLon]) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= minLat &&
    lat <= maxLat &&
    lon >= minLon &&
    lon <= maxLon
  );
}

/** A frame URL is accepted only when it stays on the network's own origin. */
function pinned(url, policy) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return '';
    if (!parsed.hostname.endsWith(policy.origin)) return '';
    if (!policy.filename.test(parsed.pathname)) return '';
    if (parsed.search || parsed.hash) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function worldSources() {
  const seen = new Set();
  const sources = [];
  for (const row of world) {
    const policy = WORLD_POLICIES[String(row?.sourceKind || '')];
    if (!policy) continue;
    const id = String(row.id || '').trim();
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    const url = pinned(row.url || row.snapshotUrl, policy);
    const snapshotUrl = pinned(row.snapshotUrl || row.url, policy);
    if (
      !id.startsWith(policy.idPrefix) ||
      seen.has(id) ||
      !inBounds(lat, lon, policy.bounds) ||
      !url ||
      url !== snapshotUrl
    )
      continue;
    seen.add(id);
    sources.push({
      id,
      pack: 'world',
      name: String(row.name || id).trim(),
      city: String(row.city || row.country || 'World'),
      cityId: String(row.cityId || ''),
      provider: String(row.provider || 'World traffic camera'),
      lat,
      lon,
      frameRefreshMs: policy.frameRefreshMs,
      headingDeg: Number.isFinite(Number(row.headingDeg))
        ? Number(row.headingDeg)
        : undefined,
      headingConfidence: String(row.headingConfidence || 'low'),
      feedType: 'image',
      sourceKind: String(row.sourceKind),
      snapshotUrl,
      license: String(row.license || ''),
      credit: String(row.credit || row.provider || ''),
    });
  }
  return sources;
}

function packSources(rows, pack) {
  return rows.map((row) => ({
    id: String(row.id),
    pack,
    name: String(row.name || row.id),
    city: String(row.city || ''),
    cityId: String(row.cityId || ''),
    provider: String(row.provider || ''),
    lat: Number(row.lat),
    lon: Number(row.lon),
    frameRefreshMs: Number(row.frameRefreshMs) || 60000,
    headingDeg: Number.isFinite(Number(row.headingDeg))
      ? Number(row.headingDeg)
      : undefined,
    headingConfidence: String(row.headingConfidence || ''),
    pitchDeg: row.pitchDeg,
    fovDeg: row.fovDeg,
    rangeM: row.rangeM,
    mountHeightM: row.mountHeightM,
    groundElevationM: row.groundElevationM,
    feedType: feedTypeOf(row.feedType),
    sourceKind: String(row.sourceKind || 'configured'),
    snapshotUrl: String(row.snapshotUrl || row.url || ''),
    license: String(row.license || ''),
    credit: String(row.credit || row.provider || ''),
  }));
}

let catalog = null;
const health = new Map();

function allSources() {
  catalog ||= [
    ...packSources(tallinn, 'tallinn'),
    ...worldSources(),
    ...packSources(warendorf, 'warendorf'),
    ...packSources(romania, 'romania'),
  ];
  return catalog;
}

function sourceById(id) {
  return allSources().find((source) => source.id === id) || null;
}

function note(id, status, message = '') {
  const source = sourceById(id);
  health.set(id, {
    id,
    status,
    sourceKind: source?.sourceKind || 'unknown',
    label: source?.name || '',
    message,
    updatedAt: Date.now(),
  });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** The `/sources` projection the CCTV layer reads. */
function sourcesPayload() {
  return {
    trimmedPacks: [],
    sources: allSources().map((source) => ({
      id: source.id,
      pack: source.pack,
      name: source.name,
      city: source.city,
      cityId: source.cityId,
      provider: source.provider,
      lat: source.lat,
      lon: source.lon,
      frameRefreshMs: source.frameRefreshMs,
      headingDeg: source.headingDeg,
      headingConfidence: source.headingConfidence || '',
      pitchDeg: source.pitchDeg,
      fovDeg: source.fovDeg,
      rangeM: source.rangeM,
      mountHeightM: source.mountHeightM,
      groundElevationM: source.groundElevationM,
      feedType: source.feedType,
      sourceKind: source.sourceKind,
      sourceUrl: source.snapshotUrl,
      browserMediaUrl: '',
      accuracyM: undefined,
      positionSource: '',
      poseSource: undefined,
      model: '',
      manufacturer: '',
      license: source.license,
      credit: source.credit || '',
      code: '',
      groundHeights: null,
    })),
  };
}

async function relay(source) {
  if (feedTypeOf(source.feedType) !== 'image' || !source.snapshotUrl) {
    return json(
      {
        error: 'video_feed_requires_node_server',
        feedType: source.feedType,
        reason:
          'Ce flux est une vidéo (HLS/MP4) : le Worker ne peut pas la découper en images.',
      },
      415,
    );
  }
  let response;
  try {
    response = await fetch(source.snapshotUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: 'image/jpeg,image/*;q=0.8' },
    });
  } catch (failure) {
    note(source.id, 'offline', String(failure?.message || failure));
    return json({ error: 'camera_unreachable' }, 502);
  }
  if (response.status >= 300 && response.status < 400) {
    void response.body?.cancel?.().catch(() => {});
    note(source.id, 'offline', 'upstream redirect refused');
    return json({ error: 'camera_redirect_refused' }, 502);
  }
  const type = String(response.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!response.ok || !RASTER_TYPES.has(type)) {
    void response.body?.cancel?.().catch(() => {});
    note(source.id, 'offline', `upstream ${response.status} ${type}`);
    return json(
      { error: 'camera_frame_unavailable', status: response.status, type },
      502,
    );
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_FRAME_BYTES) {
    void response.body?.cancel?.().catch(() => {});
    note(source.id, 'offline', 'frame too large');
    return json({ error: 'camera_frame_too_large' }, 502);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_FRAME_BYTES) {
    note(source.id, 'offline', 'frame too large');
    return json({ error: 'camera_frame_too_large' }, 502);
  }
  note(source.id, 'online');
  return new Response(bytes, {
    headers: {
      'content-type': type,
      'cache-control': 'no-store',
      'x-cctv-source': 'upstream-image',
    },
  });
}

export async function handle(request, url) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
      status: 405,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        allow: 'GET, HEAD',
      },
    });

  const sub = url.pathname.slice(PREFIX.length) || '/';
  if (sub === '/' || sub === '/sources') return json(sourcesPayload());
  if (sub === '/health') return json({ cameras: [...health.values()] });

  const stream = /^\/stream\/([^/]+)$/.exec(sub);
  if (stream) {
    const id = decodeURIComponent(stream[1]);
    const source = sourceById(id);
    if (!source) return json({ error: 'unknown_camera', id }, 404);
    return json({
      id,
      feedType: source.feedType,
      mediaUrl:
        source.feedType === 'image'
          ? null
          : `${PREFIX}/media/${encodeURIComponent(id)}`,
      frameUrl: `${PREFIX}/frame/${encodeURIComponent(id)}`,
      provider: source.provider,
      sourceKind: source.sourceKind,
    });
  }

  const media = /^\/(media|frame)\/([^/]+)(?:\/.*)?$/.exec(sub);
  if (media) {
    const id = decodeURIComponent(media[2]);
    const source = sourceById(id);
    if (!source) return json({ error: 'unknown_camera', id }, 404);
    return relay(source);
  }

  return json({ error: 'unknown_cctv_route', path: sub }, 404);
}

export const routes = Object.freeze([`${PREFIX}/*`, PREFIX]);

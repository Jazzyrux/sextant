/**
 * ATLAS — agrégation exacte par zones, côté serveur.
 *
 * Lit les shards de base produits par scripts/atlas-zones-build.mjs, agrège
 * leurs cellules (somme des poids réels) dans la grille de zones demandée par
 * le zoom, et renvoie les points ou les formes réelles quand la vue tient sous
 * le seuil de détail mesuré pour la couche.
 *
 * Aucun échantillonnage, aucun plafond caché : chaque nbval est la somme des
 * poids de toutes les cellules de base comprises dans les bornes de la zone.
 */

const META_CACHE = new Map();
const SHARD_CACHE = new Map();
const SOURCE_CACHE = new Map();
const MAX_META = 96;
const MAX_SHARDS = 96;
const MAX_ZONES = 4096;

function cacheGet(cache, key) {
  if (!cache.has(key)) return null;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function cacheSet(cache, key, value, max) {
  cache.set(key, value);
  while (cache.size > max) cache.delete(cache.keys().next().value);
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'},
});

async function getJson(env, path, cache, max) {
  const cached = cacheGet(cache, path);
  if (cached) return cached;
  const res = await env.ASSETS.fetch(new Request('https://atlas.local' + path));
  if (!res.ok) throw Object.assign(new Error(`Asset introuvable : ${path}`), {status: 404});
  const value = await res.json();
  cacheSet(cache, path, value, max);
  return value;
}

function validCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** Centre d'une géométrie publiée (GeoJSON ou format `parts` / `p` du dépôt). */
function featureCenter(record) {
  if (!record || typeof record !== 'object') return null;
  const lat = Number(record.lat ?? record.latitude);
  const lon = Number(record.lon ?? record.lng ?? record.longitude);
  if (validCoord(lat, lon)) return {lat, lon};
  let geometry = record.parts ?? record.p ?? record.polygon ?? record.coordinates ?? record.geometry?.coordinates;
  if (!geometry && Array.isArray(record.bounds) && record.bounds.length === 4) {
    const [w, s, e, n] = record.bounds.map(Number);
    if (validCoord((s + n) / 2, (w + e) / 2)) return {lat: (s + n) / 2, lon: (w + e) / 2};
  }
  if (!geometry) return null;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const visit = (node) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
      const lon = node[0], lat = node[1];
      if (validCoord(lat, lon)) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      return;
    }
    for (const child of node) visit(child);
  };
  visit(geometry);
  if (!Number.isFinite(minLat)) return null;
  return {lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2};
}

function parseBbox(text) {
  const parts = String(text || '').split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  let [w, s, e, n] = parts;
  if (w < -180 || e > 180 || s < -90 || n > 90) return null;
  if (w > e) [w, e] = [e, w];
  if (s > n) [s, n] = [n, s];
  if (w === e || s === n) return null;
  return [w, s, e, n];
}

function parseFocus(text) {
  const parts = String(text || '').split(',').map(Number);
  if (parts.length !== 2 || !validCoord(parts[0], parts[1])) return null;
  return {lat: parts[0], lon: parts[1]};
}

function round(n, digits = 6) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export async function zonesRoute(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/atlas/zones') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, {ok: false, error: 'Lecture uniquement'});
  const id = url.searchParams.get('layer') || '';
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return json(400, {ok: false, error: 'Identifiant de couche invalide'});
  const zoom = Number(url.searchParams.get('zoom') || 1);
  if (!Number.isFinite(zoom) || zoom <= 0) return json(400, {ok: false, error: 'zoom invalide'});
  const bbox = url.searchParams.has('bbox') ? parseBbox(url.searchParams.get('bbox')) : null;
  const focus = url.searchParams.has('focus') ? parseFocus(url.searchParams.get('focus')) : null;
  if (!bbox && !focus) return json(400, {ok: false, error: 'bbox ou focus requis'});
  if (url.searchParams.has('bbox') && !bbox) return json(400, {ok: false, error: 'bbox invalide'});

  let config, layer;
  try {
    config = await getJson(env, '/data/atlas-zones/config.json', META_CACHE, MAX_META);
    layer = await getJson(env, `/data/atlas-zones/layers/${id}.json`, META_CACHE, MAX_META);
  } catch (error) {
    return json(error.status || 404, {ok: false, error: error.status ? error.message : `Couche ${id} sans index de zones`});
  }

  const basePas = Number(layer.basePas);
  const pxPerDegPerZoom = Number(config.projection?.pxPerDegPerZoom || layer.pxPerDegPerZoom || 3.5356);
  const targetPx = Number(layer.targetPx || 64);
  const desiredPas = targetPx / (pxPerDegPerZoom * zoom);
  const level = Math.max(0, Math.min(24, Math.ceil(Math.log2(desiredPas / basePas))));
  const zonePas = basePas * (2 ** level);

  let minX, maxX, minY, maxY;
  if (focus) {
    minX = maxX = Math.floor(focus.lon / zonePas);
    minY = maxY = Math.floor(focus.lat / zonePas);
  } else {
    const [w, s, e, n] = bbox;
    minX = Math.floor(w / zonePas);
    maxX = Math.floor((e - 1e-12) / zonePas);
    minY = Math.max(Math.floor(-90 / zonePas), Math.floor(s / zonePas));
    maxY = Math.min(Math.floor(90 / zonePas), Math.floor((n - 1e-12) / zonePas));
  }
  const zoneCount = (maxX - minX + 1) * (maxY - minY + 1);
  if (!Number.isFinite(zoneCount) || zoneCount <= 0) return json(400, {ok: false, error: 'zone vide'});
  if (zoneCount > MAX_ZONES) {
    return json(413, {
      ok: false,
      error: `Trop de zones pour une seule requête : ${zoneCount} zones (limite explicite ${MAX_ZONES}). Baissez le zoom ou réduisez la bbox.`,
      zoneCount,
      maxZones: MAX_ZONES,
    });
  }

  // Bornes complètes des zones touchées : chaque nbval couvre toute la zone.
  const zoneWest = minX * zonePas;
  const zoneEast = (maxX + 1) * zonePas;
  const zoneSouth = minY * zonePas;
  const zoneNorth = (maxY + 1) * zonePas;
  const span = Number(layer.shardSpan || 5);
  const tx0 = Math.floor((zoneWest + 180) / span);
  const tx1 = Math.floor((zoneEast + 180 - 1e-9) / span);
  const ty0 = Math.floor((zoneSouth + 90) / span);
  const ty1 = Math.floor((zoneNorth + 90 - 1e-9) / span);
  const wanted = new Set(layer.tiles || []);
  const shardPaths = [];
  for (let tx = tx0; tx <= tx1; tx += 1) {
    for (let ty = ty0; ty <= ty1; ty += 1) {
      const key = tx + '_' + ty;
      if (wanted.has(key)) shardPaths.push(`/data/atlas-zones/base/${id}/${key}.json`);
    }
  }

  const shards = [];
  for (const path of shardPaths) {
    try {
      shards.push(await getJson(env, path, SHARD_CACHE, MAX_SHARDS));
    } catch { /* shard absent : aucune cellule dans cette tuile */ }
  }

  const zones = new Map();
  for (let zy = minY; zy <= maxY; zy += 1) {
    for (let zx = minX; zx <= maxX; zx += 1) {
      zones.set(zx + ':' + zy, {
        x: zx, y: zy,
        w: zx * zonePas, s: zy * zonePas, e: (zx + 1) * zonePas, n: (zy + 1) * zonePas,
        nbval: 0, cells: 0, metricSum: 0, metricWeight: 0,
      });
    }
  }

  for (const shard of shards) {
    for (const cell of shard.cells || []) {
      const lon = (cell[0] + 0.5) * basePas - 180;
      const lat = (cell[1] + 0.5) * basePas - 90;
      const zx = Math.floor(lon / zonePas);
      const zy = Math.floor(lat / zonePas);
      if (zx < minX || zx > maxX || zy < minY || zy > maxY) continue;
      const zone = zones.get(zx + ':' + zy);
      if (!zone) continue;
      const count = Number(cell[2]) || 0;
      zone.nbval += count;
      zone.cells += 1;
      if (layer.metric && cell.length > 3) {
        zone.metricSum += Number(cell[3]) || 0;
        zone.metricWeight += count;
      }
    }
  }

  let nbvalTotal = 0;
  let cellsTotal = 0;
  const zoneRows = [];
  for (const zone of zones.values()) {
    nbvalTotal += zone.nbval;
    cellsTotal += zone.cells;
    const row = {
      x: zone.x, y: zone.y,
      w: round(zone.w), s: round(zone.s), e: round(zone.e), n: round(zone.n),
      nbval: zone.nbval,
      cells: zone.cells,
    };
    if (layer.metric) row.value = zone.metricWeight > 0 ? round(zone.metricSum / zone.metricWeight, 2) : null;
    zoneRows.push(row);
  }
  zoneRows.sort((a, b) => a.y - b.y || a.x - b.x);

  const detailKind = layer.detailKind || (layer.kind === 'features' ? 'features' : 'points');
  const detailLimit = Number(layer.detailThreshold) || 0;
  const detailBy = layer.detailBy || (detailKind === 'features' ? 'objects' : 'cells');
  const detailMeasured = detailBy === 'objects' ? nbvalTotal : cellsTotal;
  const detailReady = level === 0 && detailLimit > 0 && detailMeasured <= detailLimit;

  let mode = 'heatmap';
  let points = null;
  let features = null;
  if (detailReady && detailKind === 'points') {
    mode = 'points';
    points = [];
    for (const shard of shards) {
      for (const cell of shard.cells || []) {
        const lon = (cell[0] + 0.5) * basePas - 180;
        const lat = (cell[1] + 0.5) * basePas - 90;
        const zx = Math.floor(lon / zonePas);
        const zy = Math.floor(lat / zonePas);
        if (!zones.has(zx + ':' + zy)) continue;
        const count = Number(cell[2]) || 0;
        if (layer.metric) {
          const value = cell.length > 3 && count > 0 ? round(Number(cell[3]) / count, 2) : null;
          points.push([round(lat, 5), round(lon, 5), count, value]);
        } else points.push([round(lat, 5), round(lon, 5), count]);
      }
    }
  } else if (detailReady && detailKind === 'features') {
    mode = 'features';
    features = [];
    const sourceBase = layer.assetBase || '/data/layers/';
    const files = layer.sourceFiles || layer.dataFiles || [];
    const cacheKey = id + '|' + files.join(',');
    let payloads = files.length && files.length * (layer.totals?.bytes || 0) <= 64 * 1024 * 1024
      ? cacheGet(SOURCE_CACHE, cacheKey)
      : null;
    if (!payloads) {
      payloads = [];
      for (const file of files) {
        const path = sourceBase + file;
        try {
          const res = await env.ASSETS.fetch(new Request('https://atlas.local' + path));
          if (!res.ok) continue;
          payloads.push(await res.json());
        } catch { /* fichier source absent */ }
      }
      if (files.length && (layer.totals?.bytes || 0) <= 8 * 1024 * 1024) cacheSet(SOURCE_CACHE, cacheKey, payloads, 4);
    }
    for (const payload of payloads) {
      const rows = Array.isArray(payload?.features) ? payload.features
        : Array.isArray(payload?.points) ? payload.points
        : Array.isArray(payload?.records) ? payload.records
        : Array.isArray(payload) ? payload : [];
      for (const row of rows) {
        const center = featureCenter(row);
        if (!center) continue;
        const zx = Math.floor(center.lon / zonePas);
        const zy = Math.floor(center.lat / zonePas);
        if (!zones.has(zx + ':' + zy)) continue;
        features.push(row);
      }
    }
  }

  const body = {
    ok: true,
    layer: id,
    zoom,
    query: focus ? 'focus' : 'bbox',
    bbox: bbox || null,
    focus: focus || null,
    basePas,
    zonePas: round(zonePas, 10),
    level,
    mode,
    detail: mode !== 'heatmap',
    detailKind,
    detailBy,
    detailMeasured,
    detailThreshold: detailLimit,
    metric: layer.metric || null,
    zones: zoneRows,
    nbvalTotal,
    cellsTotal,
    shards: shards.length,
    method: {
      nbval: 'somme exacte des poids des cellules de base (pas ' + basePas + '°) comprises dans les bornes de la zone ; aucune estimation.',
      zoneSize: 'maille de base × 2^' + level + ' = ' + round(zonePas, 10) + '° pour ce zoom (' + targetPx + ' px par zone sur la projection).',
      detail: mode === 'heatmap'
        ? `heatmap : ${detailMeasured} ${detailBy === 'objects' ? 'objets' : 'cellules'} au-dessus du seuil mesuré ${detailLimit} (ou niveau de base non atteint).`
        : `détail : ${detailMeasured} ${detailBy === 'objects' ? 'objets' : 'cellules'} sous le seuil mesuré ${detailLimit} au niveau de base.`,
    },
    totals: layer.totals,
  };
  if (points) body.points = points;
  if (features) body.features = features;
  if (request.method === 'HEAD') return new Response(null, {status: 200, headers: {'Content-Type': 'application/json'}});
  return json(200, body);
}

export default zonesRoute;

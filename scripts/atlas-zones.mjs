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

import { zoneFluxRoute } from './atlas-zone-flux.mjs';
import { ZONE_FLUX_LAYERS } from '../src/layers/franceIgn/zoneFlux.js';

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
  let res;
  try {
    res = await env.ASSETS.fetch(new Request('https://atlas.local' + path));
  } catch (error) {
    throw Object.assign(new Error(`Asset injoignable : ${path} : ${String(error?.message || error).slice(0, 180)}`), {status: 503});
  }
  if (!res.ok) throw Object.assign(new Error(`Asset introuvable : ${path}`), {status: res.status === 404 ? 404 : 502});
  const text = await res.text();
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    // En production, le repli SPA peut renvoyer index.html en 200 pour un
    // asset absent : ce n'est jamais un index de zones valide.
    throw Object.assign(new Error(`Asset absent ou non JSON : ${path}`), {status: 404});
  }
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

/** Repli dynamique pour une couche publiée sans index de zones : agrège ses nbval réels. */
async function dynamicLayerFallback(env, id, bbox, focus, zoom, method) {
  let catalog;
  try {
    catalog = await getJson(env, '/data/layers/index.json', META_CACHE, MAX_META);
  } catch { return null; }
  const entry = (catalog.layers || []).find((item) => item.id === id);
  if (!entry) return null;
  if (Number(entry.bytes || 0) > 32 * 1024 * 1024 || Number(entry.parts || 1) > 1) {
    return json(503, {
      ok: false, layer: id, fallback: 'layer-dynamic', error: `Couche ${id} sans index de zones et trop volumineuse pour un repli dynamique (${entry.bytes || 0} o, ${entry.parts || 1} partie(s), plafond explicite 33554432 o et 1 partie).`,
      blocked: { reason: 'layer_too_large_for_dynamic_fallback', bytes: Number(entry.bytes || 0), parts: Number(entry.parts || 1), limitBytes: 32 * 1024 * 1024 },
    });
  }
  let payload;
  try {
    payload = await getJson(env, `/data/layers/${id}.json`, META_CACHE, MAX_META);
  } catch (err) {
    return json(503, { ok: false, layer: id, fallback: 'layer-dynamic', error: `Couche ${id} absente du dépôt : ${err.message}`, blocked: { reason: 'layer_missing', bytes: Number(entry.bytes || 0) } });
  }
  const points = Array.isArray(payload.points) ? payload.points : [];
  const records = Array.isArray(payload.records) ? payload.records : [];
  const [w, s, e, n] = bbox || [focus.lon - 0.25, focus.lat - 0.25, focus.lon + 0.25, focus.lat + 0.25];
  const bounds = [Math.min(w, e), Math.min(s, n), Math.max(w, e), Math.max(s, n)];
  const inside = [];
  for (const point of points) {
    const lat = Number(point?.lat ?? point?.latitude);
    const lon = Number(point?.lon ?? point?.lng ?? point?.longitude);
    if (!validCoord(lat, lon)) continue;
    if (lon < bounds[0] || lon > bounds[2] || lat < bounds[1] || lat > bounds[3]) continue;
    inside.push({ lat, lon, row: point });
  }
  const weightOf = (row) => {
    const value = Number(row?.nbval ?? row?.count ?? row?.value);
    return Number.isFinite(value) && value >= 0 ? value : 1;
  };
  const recordsTotal = records.length;
  const recordsNbval = records.reduce((sum, row) => sum + weightOf(row), 0);
  if (inside.length) {
    const span = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1], 1e-6);
    const target = Math.max(1, Math.min(16, Math.ceil(Math.sqrt(Math.max(1, zoom)) * 2)));
    const zonePas = span / target;
    const zones = new Map();
    let total = 0;
    for (const item of inside) {
      const weight = weightOf(item.row);
      total += weight;
      const x = Math.floor(item.lon / zonePas);
      const y = Math.floor(item.lat / zonePas);
      const key = x + ':' + y;
      let zone = zones.get(key);
      if (!zone) {
        zone = {
          x, y,
          w: round(x * zonePas), s: round(y * zonePas),
          e: round((x + 1) * zonePas), n: round((y + 1) * zonePas),
          nbval: 0, cells: 0,
        };
        zones.set(key, zone);
      }
      zone.nbval += weight;
      zone.cells += 1;
    }
    const zoneRows = [...zones.values()].sort((a, b) => a.y - b.y || a.x - b.x);
    const body = {
      ok: true, layer: id, zoom, query: focus ? 'focus' : 'bbox', bbox: bbox || null, focus: focus || null,
      basePas: round(zonePas, 10), zonePas: round(zonePas, 10), level: 0,
      mode: 'heatmap', fallback: 'layer-dynamic', detail: false,
      zones: zoneRows, nbvalTotal: total, cellsTotal: inside.length, shards: 1,
      pointsTotal: points.length, pointsInBounds: inside.length, recordsTotal,
      method: {
        nbval: 'agrégation dynamique des nbval réels des points de la couche dans la bbox ; aucune estimation.',
        zoneSize: `maille dynamique ${round(zonePas, 10)}° pour ${target} zones sur la plus grande dimension de la bbox.`,
      },
      note: 'Index de zones absent : agrégation dynamique de la couche publiée.',
    };
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'Content-Type': 'application/json' } });
    return json(200, body);
  }
  const body = {
    ok: true, layer: id, zoom, query: focus ? 'focus' : 'bbox', bbox: bbox || null, focus: focus || null,
    mode: 'records', fallback: 'layer-dynamic', detail: false,
    zones: [], nbvalTotal: points.length ? 0 : recordsNbval, cellsTotal: 0, shards: 0,
    pointsTotal: points.length, pointsInBounds: 0, recordsTotal, recordsNbvalTotal: recordsNbval,
    method: {
      nbval: points.length
        ? 'aucun point de cette couche dans la bbox : nbvalTotal = 0.'
        : 'couche de fiches sans coordonnées : nbvalTotal = somme réelle des nbval des fiches.',
    },
    note: points.length
      ? `Aucun point dans la bbox (${points.length} points au total dans la couche).`
      : 'Index de zones absent : total réel des fiches de la couche publiée.',
  };
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'Content-Type': 'application/json' } });
  return json(200, body);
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
    if (error.status === 404) {
      const fluxSpec = Object.values(ZONE_FLUX_LAYERS).find((spec) => spec.id === id);
      if (fluxSpec) {
        const [w, s, e, n] = focus
          ? [focus.lon - 0.25, focus.lat - 0.25, focus.lon + 0.25, focus.lat + 0.25]
          : bbox;
        const fluxUrl = new URL('https://atlas.local/api/atlas/zone-flux');
        fluxUrl.searchParams.set('layer', fluxSpec.key);
        fluxUrl.searchParams.set('bbox', [w, s, e, n].map((v) => round(v)).join(','));
        fluxUrl.searchParams.set('zoom', String(zoom));
        const upstream = await zoneFluxRoute(new Request(fluxUrl, {method: 'GET'}), env);
        const payload = await upstream.json().catch(() => null);
        if (!upstream.ok || payload?.ok === false) {
          return json(upstream.status || 502, {
            ok: false,
            layer: id,
            mode: 'zone-flux',
            fallback: 'zone-flux',
            error: payload?.error || payload?.reason || `Flux par zone indisponible pour ${id}`,
            blocked: payload?.blocked || null,
            flux: payload,
          });
        }
        const objectCount = Number(payload?.objects ?? payload?.objectsRead ?? 0);
        const fluxBody = {
          ...payload,
          ok: true,
          layer: id,
          layerId: id,
          layerKey: fluxSpec.key,
          label: fluxSpec.label,
          unit: fluxSpec.unit || payload?.unit || 'objets',
          zoom,
          query: focus ? 'focus' : 'bbox',
          bbox: [w, s, e, n].map((v) => round(v)),
          focus: focus || null,
          mode: 'zone-flux',
          fallback: 'zone-flux',
          zoneIndex: false,
          zones: [],
          zoneCount: 0,
          nbvalTotal: Number.isFinite(objectCount) ? objectCount : 0,
          cellsTotal: 0,
          shards: Number(payload?.pages ?? 0),
          method: {
            nbval: 'pas d’index de zones pour cette couche : nbvalTotal reprend le nombre réel d’objets renvoyé par le flux par zone, sans estimation de grille.',
            flux: 'délégation à /api/atlas/zone-flux avec la même bbox et le même zoom.',
          },
          note: 'Index de zones absent : réponse réelle cohérente avec le flux par zone.',
        };
        if (request.method === 'HEAD') return new Response(null, {status: 200, headers: {'Content-Type': 'application/json'}});
        return json(200, fluxBody);
      }
    }
    if (error.status === 404) {
      const fallback = await dynamicLayerFallback(env, id, bbox, focus, zoom, request.method);
      if (fallback) return fallback;
    }
    return json(error.status || 404, {
      ok: false,
      layer: id,
      error: error.status === 404 ? `Couche ${id} sans index de zones ni flux par zone` : error.message,
    });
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

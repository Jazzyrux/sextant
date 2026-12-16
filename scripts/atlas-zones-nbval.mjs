/**
 * ATLAS — vérification nbval des zones.
 *
 * Pour chaque couche lourde indexée par zones, tire 100 zones au hasard
 * (position et zoom), interroge la route serveur `/api/atlas/zones` et
 * recalcule indépendamment le compte réel depuis les fichiers sources
 * d'origine (aucun shard, aucune valeur déclarée). Compare nbval et compte
 * réel : 100/100 attendu par couche.
 *
 * Usage : node scripts/atlas-zones-nbval.mjs [--draws=100] [--base=http://...]
 */
import {readFile, stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import worker from './site-worker.mjs';

const ROOT = resolve(import.meta.dirname, '..');
function arg(name, fallback) {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
}
const DRAWS = Math.max(1, Number(arg('draws', '100')) || 100);
const BASE = arg('base', null);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
function pointOf(v) {
  if (!v || typeof v !== 'object') return null;
  if (Array.isArray(v)) {
    const [a, b] = v;
    return typeof a === 'number' && typeof b === 'number' && validCoord(a, b) ? {lat: a, lon: b} : null;
  }
  const lat = Number(v.lat ?? v.latitude), lon = Number(v.lon ?? v.lng ?? v.longitude);
  return validCoord(lat, lon) ? {lat, lon} : null;
}
function weightOf(v, feature = false) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 1;
  const c = feature ? Number(v.count ?? v.nbval) : Number(v.count ?? v.nbval ?? v.n ?? v.value);
  return Number.isFinite(c) && c > 0 ? c : 1;
}
function geometryCenter(record) {
  if (!record || typeof record !== 'object') return null;
  const direct = pointOf(record);
  if (direct) return direct;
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
        minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
      }
      return;
    }
    for (const c of node) visit(c);
  };
  visit(geometry);
  return Number.isFinite(minLat) ? {lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2} : null;
}
function payloadRows(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  for (const key of ['features', 'points', 'records', 'countries']) {
    if (Array.isArray(payload[key]) && payload[key].length) return payload[key];
  }
  return [];
}

async function localAsset(request) {
  const pathname = new URL(request.url).pathname;
  const file = resolve(ROOT, 'public' + pathname);
  try {
    const info = await stat(file);
    if (!info.isFile()) return new Response('absent', {status: 404});
    return new Response(await readFile(file));
  } catch {
    return new Response('absent', {status: 404});
  }
}
const env = {ASSETS: {fetch: localAsset}};

async function serverZones(layer, zoom, focus) {
  if (BASE) {
    const url = `${BASE}/api/atlas/zones?layer=${encodeURIComponent(layer)}&zoom=${encodeURIComponent(zoom)}&focus=${encodeURIComponent(focus)}`;
    const res = await fetch(url);
    return {status: res.status, body: await res.json()};
  }
  const url = `https://atlas.test/api/atlas/zones?layer=${encodeURIComponent(layer)}&zoom=${encodeURIComponent(zoom)}&focus=${encodeURIComponent(focus)}`;
  const res = await worker.fetch(new Request(url), env);
  return {status: res.status, body: await res.json()};
}

async function sourceRecords(layerId, manifest) {
  const rows = [];
  for (const file of manifest.sourceFiles || manifest.dataFiles || []) {
    const filePath = resolve(ROOT, 'public' + manifest.assetBase + file);
    if (!existsSync(filePath)) continue;
    const payload = JSON.parse(await readFile(filePath, 'utf8'));
    for (const row of payloadRows(payload)) {
      if (manifest.detailKind === 'features') {
        const p = geometryCenter(row);
        if (p) rows.push({lat: p.lat, lon: p.lon, count: weightOf(row, true), raw: row});
      } else {
        const p = pointOf(row);
        if (!p) continue;
        const isArray = Array.isArray(row);
        const count = isArray
          ? (Number.isFinite(Number(row[3])) && Number(row[3]) > 0 ? Number(row[3]) : 1)
          : weightOf(row);
        rows.push({lat: p.lat, lon: p.lon, count, raw: row});
      }
    }
  }
  return rows;
}

async function main() {
  const inventory = JSON.parse(await readFile(resolve(ROOT, 'public/data/atlas-zones/inventory.json'), 'utf8'));
  const layers = inventory.layers.filter((l) => l.zoneCapable).map((l) => l.id).sort();
  const summary = [];
  let allOk = true;
  for (const id of layers) {
    const manifest = JSON.parse(await readFile(resolve(ROOT, 'public/data/atlas-zones/layers', id + '.json'), 'utf8'));
    const records = await sourceRecords(id, manifest);
    if (!records.length) {
      summary.push({layer: id, draws: DRAWS, ok: 0, error: 'aucune source lisible'});
      allOk = false;
      continue;
    }
    const random = rng(0x5eed + id.split('').reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7));
    const zooms = [1, 10, 100, 1000, 4000];
    let ok = 0;
    let firstError = null;
    for (let draw = 0; draw < DRAWS; draw += 1) {
      const seed = records[Math.floor(random() * records.length)];
      const zoom = zooms[Math.floor(random() * zooms.length)];
      const focus = `${seed.lat},${seed.lon}`;
      const {status, body} = await serverZones(id, zoom, focus);
      if (status !== 200 || !body.ok || !body.zones?.[0]) {
        firstError = `HTTP ${status} ${body.error || ''}`;
        break;
      }
      const row = body.zones[0];
      // Même chaîne que le serveur : chaque objet source tombe dans sa cellule
      // de base (centre de cellule), puis la cellule tombe dans la zone.
      const real = records.reduce((sum, r) => {
        const ci = Math.floor((r.lon + 180) / manifest.basePas);
        const cj = Math.floor((r.lat + 90) / manifest.basePas);
        const clon = (ci + 0.5) * manifest.basePas - 180;
        const clat = (cj + 0.5) * manifest.basePas - 90;
        const x = Math.floor(clon / body.zonePas);
        const y = Math.floor(clat / body.zonePas);
        return x === row.x && y === row.y ? sum + r.count : sum;
      }, 0);
      if (real === row.nbval && body.nbvalTotal === row.nbval) ok += 1;
      else if (!firstError) firstError = `zoom ${zoom} focus ${focus} : serveur ${row.nbval} ≠ réel ${real}`;
    }
    if (ok !== DRAWS) allOk = false;
    summary.push({layer: id, draws: DRAWS, ok, ...(firstError ? {firstError} : {})});
    console.log(`${id} : nbval ${ok}/${DRAWS}${firstError ? ' — ' + firstError : ''}`);
  }
  console.log(JSON.stringify({ok: allOk, layers: summary.length, summary}, null, 2));
  if (!allOk) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

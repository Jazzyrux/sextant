/**
 * ATLAS — construire l'inventaire mesuré des couches et l'index par zones.
 *
 * Tout est mesuré sur les fichiers réellement servis par le dépôt :
 *   - octets = somme des fichiers de la couche sur disque ;
 *   - objets = somme des poids réels (count ou 1 par enregistrement) lus dans
 *     les données, jamais une valeur déclarée recopiée ;
 *   - lourde = au-dessus du 90e percentile mesuré des objets ou des octets ;
 *   - maille de base = maille publiée par la source (maille.pas, grid.pas, pas)
 *     sinon plus petite maille d'une échelle mondiale qui tient sous le budget
 *     de cellules mesuré pour le serveur.
 *
 * Sortie :
 *   public/data/atlas-zones/inventory.json
 *   public/data/atlas-zones/config.json
 *   public/data/atlas-zones/layers/<id>.json
 *   public/data/atlas-zones/base/<id>/<tx>_<ty>.json
 */
import {createHash} from 'node:crypto';
import {mkdir, readdir, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(import.meta.dirname, '..');
const LAYERS = join(ROOT, 'public/data/layers');
const REF = join(ROOT, 'public/atlas/referentiels');
const LIVE = join(ROOT, 'public/data/live-sources');
const OUT = join(ROOT, 'public/data/atlas-zones');

const DETAIL_TARGET_BYTES = 128 * 1024; // une réponse de détail reste un petit morceau
const ZONE_TARGET_BYTES = 64 * 1024; // une réponse de zones reste sous 64 Kio
const MAX_BASE_CELLS = 300000; // sans maille publiée : budget mémoire mesuré par couche
const SHARD_SPAN = 5; // degrés par shard de base
const GRID_CANDIDATES = [1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005];

const fmt = (n) => Number(n.toFixed(8));

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[i];
}

async function fileSize(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

function validCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function pointOf(value) {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    // Les listes de points du dépôt sont [lat, lon, ...].
    const [a, b] = value;
    if (typeof a === 'number' && typeof b === 'number' && validCoord(a, b)) return {lat: a, lon: b};
    return null;
  }
  const lat = Number(value.lat ?? value.latitude ?? value.lat_dd ?? value.la);
  const lon = Number(value.lon ?? value.lng ?? value.longitude ?? value.lon_dd ?? value.lo);
  if (validCoord(lat, lon)) return {lat, lon};
  return null;
}

function weightOf(value, feature = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 1;
  const c = feature ? Number(value.count ?? value.nbval) : Number(value.count ?? value.nbval ?? value.n ?? value.value);
  return Number.isFinite(c) && c > 0 ? c : 1;
}

function metricOf(value, name) {
  if (!name || !value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = Number(value[name]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Centre d'une géométrie GeoJSON ou du format `parts` / `p` du dépôt. */
function geometryCenter(record) {
  if (!record || typeof record !== 'object') return null;
  const direct = pointOf(record);
  if (direct) return direct;
  let geometry = record.parts ?? record.p ?? record.polygon ?? record.coordinates ?? record.geometry?.coordinates;
  if (!geometry && typeof record.geometry === 'string' && Array.isArray(record.bounds)) geometry = record.bounds;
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

function payloadRecords(payload) {
  if (!payload) return {kind: null, rows: []};
  if (Array.isArray(payload)) return {kind: 'points', rows: payload};
  for (const key of ['features', 'points', 'records', 'countries']) {
    if (Array.isArray(payload[key]) && payload[key].length) {
      return {kind: key === 'features' ? 'features' : 'points', rows: payload[key]};
    }
  }
  return {kind: null, rows: []};
}

function recordsOfPayloads(payloads) {
  const rows = [];
  let kind = null;
  for (const payload of payloads) {
    const found = payloadRecords(payload);
    if (!found.kind) continue;
    kind ??= found.kind;
    for (const row of found.rows) rows.push(row);
  }
  if (kind === 'features') {
    return {
      kind: 'features',
      records: rows.map((row) => {
        const center = geometryCenter(row);
        return center ? {lat: center.lat, lon: center.lon, count: weightOf(row, true), metric: metricOf(row, 'prixM2') ?? null, raw: row} : null;
      }).filter(Boolean),
    };
  }
  if (kind === 'points') {
    return {
      kind: 'points',
      records: rows.map((row) => {
        const p = pointOf(row);
        if (!p) return null;
        const isObject = row && typeof row === 'object' && !Array.isArray(row);
        const weight = Array.isArray(row) ? (Number.isFinite(Number(row[3])) && Number(row[3]) > 0 ? Number(row[3]) : 1) : weightOf(row);
        const prix = isObject ? metricOf(row, 'prixM2') : null;
        return {lat: p.lat, lon: p.lon, count: weight, metric: prix, raw: row};
      }).filter(Boolean),
    };
  }
  // Enregistrements sans coordonnée : comptés pour l'inventaire, pas pour la carte.
  return {kind: 'records', records: rows.map((row) => ({lat: null, lon: null, count: weightOf(row), metric: null, raw: row}))};
}

/** Fichiers réellement servis pour une couche du catalogue. */
async function catalogFiles(entry) {
  const id = entry.id;
  const files = new Set();
  const direct = `${id}.json`;
  if (existsSync(join(LAYERS, direct))) files.add(direct);
  const manifestPath = join(LAYERS, `${id}.parts.json`);
  if (existsSync(manifestPath)) {
    files.add(`${id}.parts.json`);
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      for (const part of manifest.parts || []) if (part.file) files.add(part.file);
    } catch { /* manifeste illisible : mesuré quand même */ }
  }
  if (direct in files || existsSync(join(LAYERS, direct))) {
    try {
      const manifest = JSON.parse(await readFile(join(LAYERS, direct), 'utf8'));
      if (Array.isArray(manifest.parts)) {
        for (const part of manifest.parts) if (part && typeof part === 'object' && part.file) files.add(part.file);
      } else if (Number.isInteger(manifest.parts) && manifest.parts > 1) {
        for (let i = 1; i <= manifest.parts; i += 1) {
          const file = `${id}.part-${String(i).padStart(2, '0')}.json`;
          if (existsSync(join(LAYERS, file))) files.add(file);
        }
      }
    } catch { /* pas un manifeste JSON */ }
  }
  if (!files.size && Number.isInteger(entry.parts) && entry.parts > 1) {
    for (let i = 1; i <= entry.parts; i += 1) {
      const file = `${id}.part-${String(i).padStart(2, '0')}.json`;
      if (existsSync(join(LAYERS, file))) files.add(file);
    }
  }
  return [...files];
}

async function readPayloads(baseDir, files) {
  const payloads = [];
  for (const file of files) {
    try {
      payloads.push(JSON.parse(await readFile(join(baseDir, file), 'utf8')));
    } catch { /* fichier absent ou non JSON */ }
  }
  return payloads;
}

async function openBasesCatalog() {
  try {
    const code = await readFile(join(ROOT, 'public/atlas/open-bases.js'), 'utf8');
    const window = {};
    const document = {readyState: 'complete', addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }};
    const context = {window, document, console, Intl, URL, fetch: async () => { throw new Error('hors ligne'); }, JSON, Math, Number, String, Object, Array, Map, Set};
    vm.runInNewContext(code, context, {timeout: 2000});
    return new Map((window.ATLAS_OPEN_BASES?.catalog?.() || []).map((b) => [b.id, b]));
  } catch {
    return new Map();
  }
}

function refLayer(id, plan) {
  return {id, source: 'referentiel', ...plan};
}

async function localReferentielLayers(openCatalog, filesize) {
  const layers = [];
  const add = (id, plan) => layers.push(refLayer(id, plan));
  const manifestCache = new Map();
  const readManifest = async (path) => {
    if (!manifestCache.has(path)) manifestCache.set(path, JSON.parse(await readFile(join(REF, path), 'utf8')));
    return manifestCache.get(path);
  };
  const partsOf = (manifest) => (manifest.parts || []).map((p) => p.file).filter(Boolean);

  const finess = await readManifest('finess/index.json');
  add('ouv-fr-finess', {
    label: 'Établissements de santé · FINESS',
    unit: 'établissements',
    files: ['finess/index.json', ...partsOf(finess)],
    manifest: 'finess/index.json',
    dataFiles: partsOf(finess),
  });

  const rpps = await readManifest('rpps/index.json');
  add('ouv-fr-rpps', {
    label: 'Professionnels de santé · RPPS',
    unit: 'professionnels',
    files: ['rpps/index.json', ...partsOf(rpps)],
    manifest: 'rpps/index.json',
    dataFiles: partsOf(rpps),
    pointArrays: true,
  });

  const iris = await readManifest('iris/index.json');
  const irisParts = partsOf(iris);
  for (const [id, label] of [
    ['ouv-fr-iris-population', 'IRIS · population'],
    ['ouv-fr-iris-profils', 'IRIS · profils sociaux'],
    ['ouv-fr-iris-revenus', 'IRIS · revenus'],
  ]) add(id, {label, unit: 'IRIS', files: ['iris/index.json', ...irisParts], manifest: 'iris/index.json', dataFiles: irisParts, extraPath: 'iris'});

  const culture = await readManifest('culture/index.json');
  for (const [key, meta] of Object.entries(culture.layers || {})) {
    const parts = (meta.parts || []).map((p) => p.file).filter(Boolean);
    add(meta.id, {
      label: meta.label || meta.id,
      unit: 'objets',
      files: ['culture/index.json', ...parts],
      manifest: 'culture/index.json',
      dataFiles: parts,
      cultureKey: key,
    });
  }

  const singles = [
    ['ouv-fr-entreprises-sirene', 'entreprises.json', 'Établissements · SIRENE', 'établissements', false],
    ['ouv-fr-pharmacies-magosm', 'pharmacies.json', 'Pharmacies · Magosm', 'pharmacies', false],
    ['ouv-fr-centres-sante', 'centres-sante.json', 'Centres de santé', 'centres', false],
    ['ouv-fr-znieff1', 'znieff1.json', 'ZNIEFF type 1', 'zones', true],
    ['ouv-fr-znieff2', 'znieff2.json', 'ZNIEFF type 2', 'zones', true],
    ['ouv-fr-natura2000-sic', 'natura2000-sic.json', 'Natura 2000 · SIC', 'sites', true],
    ['ouv-fr-natura2000-zps', 'natura2000-zps.json', 'Natura 2000 · ZPS', 'sites', true],
    ['ouv-fr-vigicrues', 'vigicrues.json', 'Vigicrues', 'tronçons', true],
  ];
  for (const [id, file, fallbackLabel, unit, featureFile] of singles) {
    if (!existsSync(join(REF, file))) continue;
    const meta = openCatalog.get(id) || {};
    add(id, {
      label: meta.label || fallbackLabel,
      unit: meta.unit || unit,
      files: [file],
      dataFiles: [file],
      featureFile: featureFile ? file : null,
    });
  }
  return layers;
}

async function measureCatalogEntry(entry) {
  const files = await catalogFiles(entry);
  let bytes = 0;
  for (const file of files) bytes += await fileSize(join(LAYERS, file));
  const payloads = await readPayloads(LAYERS, files.filter((f) => !f.endsWith('.parts.json')));
  const {kind, records} = recordsOfPayloads(payloads);
  const spatial = records.some((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  let objects = 0;
  for (const r of records) objects += r.count;
  let nativePas = Number(payloads.find((p) => p?.maille?.pas)?.maille?.pas ?? payloads.find((p) => p?.grid?.pas)?.grid?.pas ?? payloads.find((p) => p?.pas)?.pas);
  if (!Number.isFinite(nativePas) || nativePas <= 0) nativePas = null;
  let metric = null;
  if (entry.id === 'fr-dvf-sales') metric = {name: 'prixM2', unit: '€/m²', aggregate: 'weightedMean'};
  let avgFeatureBytes = null;
  if (kind === 'features') {
    const rows = [];
    for (const payload of payloads) {
      const found = payloadRecords(payload);
      if (found.kind === 'features') for (const row of found.rows.slice(0, 20)) rows.push(row);
      if (rows.length >= 20) break;
    }
    if (rows.length) avgFeatureBytes = Math.max(1, Math.round(rows.reduce((sum, row) => sum + JSON.stringify(row).length, 0) / rows.length));
  }
  return {
    id: entry.id,
    source: 'catalog',
    label: entry.label || entry.id,
    unit: entry.unit || 'objets',
    kind,
    spatial,
    files,
    bytes,
    objects,
    declared: {count: entry.count ?? null, bytes: entry.bytes ?? null},
    nativePas,
    metric,
    dataFiles: files.filter((f) => !f.endsWith('.parts.json')),
    baseDir: 'data/layers',
    assetBase: '/data/layers/',
    detailKind: kind,
    avgFeatureBytes,
  };
}

async function measureRefLayer(plan, openCatalog) {
  const baseDir = join(REF);
  let bytes = 0;
  for (const file of plan.files || []) bytes += await fileSize(join(REF, file));
  const payloads = await readPayloads(baseDir, plan.dataFiles || []);
  const {kind, records} = recordsOfPayloads(payloads);
  const spatial = records.some((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  let objects = 0;
  for (const r of records) objects += r.count;
  const meta = openCatalog.get(plan.id) || {};
  let avgFeatureBytes = null;
  if (kind === 'features') {
    const rows = [];
    for (const payload of payloads) {
      const found = payloadRecords(payload);
      if (found.kind === 'features') for (const row of found.rows.slice(0, 20)) rows.push(row);
      if (rows.length >= 20) break;
    }
    if (rows.length) avgFeatureBytes = Math.max(1, Math.round(rows.reduce((sum, row) => sum + JSON.stringify(row).length, 0) / rows.length));
  }
  let nativePas = null;
  if (plan.id === 'ouv-fr-entreprises-sirene') {
    const m = payloads.find((p) => p?.pas != null);
    if (m) nativePas = Number(m.pas);
  }
  return {
    id: plan.id,
    source: 'referentiel',
    label: meta.label || plan.label || plan.id,
    unit: meta.unit || plan.unit || 'objets',
    kind,
    spatial,
    files: plan.files || [],
    bytes,
    objects,
    declared: {count: meta.count ?? null, bytes: meta.bytes ?? null},
    nativePas: Number.isFinite(nativePas) && nativePas > 0 ? nativePas : null,
    metric: null,
    dataFiles: plan.dataFiles || [],
    baseDir: 'referentiels',
    assetBase: '/atlas/referentiels/',
    detailKind: plan.featureFile || kind === 'features' ? 'features' : kind,
    sourceFiles: plan.dataFiles || [],
    avgFeatureBytes,
  };
}

async function measureLiveSources() {
  const files = ['index.json'];
  try {
    for (const name of await readdir(LIVE)) {
      if (/^part-\d+\.json$/.test(name)) files.push(name);
    }
  } catch { /* pas de dossier */ }
  let bytes = 0;
  let objects = 0;
  for (const file of files) {
    bytes += await fileSize(join(LIVE, file));
    if (file === 'index.json') continue;
    try {
      const payload = JSON.parse(await readFile(join(LIVE, file), 'utf8'));
      objects += (payload.sources || []).length;
    } catch { /* shard illisible */ }
  }
  return {
    id: 'live-sources',
    source: 'flux',
    label: 'Sources live · catalogue Sextant',
    unit: 'sources',
    kind: 'records',
    spatial: false,
    files,
    bytes,
    objects,
    declared: {count: 13848, bytes: 12000000},
    nativePas: null,
    metric: null,
    dataFiles: [],
    baseDir: 'data/live-sources',
    detailKind: 'records',
  };
}

async function readLayerRecords(meta) {
  if (meta.source === 'catalog') {
    const payloads = await readPayloads(LAYERS, meta.dataFiles);
    return recordsOfPayloads(payloads);
  }
  if (meta.source === 'referentiel') {
    const payloads = await readPayloads(REF, meta.dataFiles);
    return recordsOfPayloads(payloads);
  }
  return {kind: 'records', records: []};
}

function chooseBasePas(meta, records) {
  if (meta.nativePas) return meta.nativePas;
  // Mesure : la maille la plus fine qui tient sous le budget de cellules.
  for (const pas of [...GRID_CANDIDATES].reverse()) {
    const cells = new Set();
    for (const r of records) {
      if (!Number.isFinite(r.lat)) continue;
      cells.add(Math.floor((r.lat + 90) / pas) + ':' + Math.floor((r.lon + 180) / pas));
      if (cells.size > MAX_BASE_CELLS) break;
    }
    if (cells.size <= MAX_BASE_CELLS) return pas;
  }
  return 1;
}

function compactRecord(record, metric) {
  if (metric) return [Number(record.lat.toFixed(5)), Number(record.lon.toFixed(5)), record.count, Number((record.metric * record.count).toFixed(2))];
  return [Number(record.lat.toFixed(5)), Number(record.lon.toFixed(5)), record.count];
}

async function buildLayer(meta, records, config) {
  const basePas = chooseBasePas(meta, records);
  const cells = new Map();
  const lonX = new Map();
  let indexed = 0;
  for (const r of records) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
    const x = Math.floor((r.lon + 180) / basePas);
    const y = Math.floor((r.lat + 90) / basePas);
    const key = x + ':' + y;
    let cell = cells.get(key);
    if (!cell) {
      cell = {lat: (y + 0.5) * basePas - 90, lon: (x + 0.5) * basePas - 180, count: 0, metricSum: 0};
      cells.set(key, cell);
    }
    cell.count += r.count;
    if (meta.metric && r.metric != null) cell.metricSum += r.metric * r.count;
    indexed += r.count;
  }
  const shards = new Map();
  for (const cell of cells.values()) {
    const tx = Math.floor((cell.lon + 180) / SHARD_SPAN);
    const ty = Math.floor((cell.lat + 90) / SHARD_SPAN);
    const key = tx + '_' + ty;
    if (!shards.has(key)) shards.set(key, {tx, ty, cells: []});
    const cx = Math.floor((cell.lon + 180) / basePas);
    const cy = Math.floor((cell.lat + 90) / basePas);
    const row = meta.metric
      ? [cx, cy, Math.round(cell.count), Number(cell.metricSum.toFixed(2))]
      : [cx, cy, Math.round(cell.count)];
    shards.get(key).cells.push(row);
  }

  // Mesure de la taille réelle d'un enregistrement de détail et du seuil associé.
  const sample = compactRecord(records[0], meta.metric);
  const recordBytes = meta.kind === 'features' && meta.avgFeatureBytes
    ? meta.avgFeatureBytes
    : Buffer.byteLength(JSON.stringify(sample));
  const detailThreshold = Math.max(1, Math.floor(DETAIL_TARGET_BYTES / Math.max(8, recordBytes)));
  const zoneSampleBytes = Buffer.byteLength(JSON.stringify({w: -5.1234, s: 42.1234, e: -5.0, n: 42.5, nbval: 123456, cells: 12, value: 1234.56}));
  const zonesAcross = Math.max(4, Math.floor(Math.sqrt(ZONE_TARGET_BYTES / Math.max(32, zoneSampleBytes))));
  const targetPx = Math.round(1280 / zonesAcross); // viewport de référence 1280 px
  // Projection de app.js : R = min(W*0.46, H*0.43) * zoom ; px/deg = R*1.85/180 (W=1280,H=800).
  const pxPerDegPerZoom = Number(((Math.min(1280 * 0.46, 800 * 0.43) * 1.85) / 180).toFixed(4));

  const layerDir = join(OUT, 'base', meta.id);
  await mkdir(layerDir, {recursive: true});
  const tiles = [];
  for (const [key, shard] of [...shards.entries()].sort()) {
    await writeFile(join(layerDir, key + '.json'), JSON.stringify({tx: shard.tx, ty: shard.ty, cells: shard.cells}));
    tiles.push(key);
  }
  const manifest = {
    id: meta.id,
    label: meta.label,
    unit: meta.unit,
    kind: meta.kind,
    detailKind: meta.detailKind,
    basePas,
    shardSpan: SHARD_SPAN,
    tiles,
    totals: {objects: indexed, cells: cells.size, records: records.length, bytes: meta.bytes},
    metric: meta.metric || null,
    detailThreshold,
    detailRecordBytes: recordBytes,
    detailTargetBytes: DETAIL_TARGET_BYTES,
    files: meta.files,
    dataFiles: meta.dataFiles,
    baseDir: meta.baseDir,
    assetBase: meta.assetBase,
    sourceFiles: meta.sourceFiles || meta.dataFiles || [],
    detailBy: meta.kind === 'features' ? 'objects' : 'cells',
    zonesAcross,
    targetPx,
    pxPerDegPerZoom,
  };
  await writeFile(join(OUT, 'layers', meta.id + '.json'), JSON.stringify(manifest));
  return manifest;
}

async function main() {
  await mkdir(join(OUT, 'layers'), {recursive: true});
  await rm(join(OUT, 'base'), {recursive: true, force: true});
  await mkdir(join(OUT, 'base'), {recursive: true});

  const catalog = JSON.parse(await readFile(join(LAYERS, 'index.json'), 'utf8'));
  const openCatalog = await openBasesCatalog();
  const inventory = [];
  for (const entry of catalog.layers || []) {
    inventory.push(await measureCatalogEntry(entry));
  }
  const refs = await localReferentielLayers(openCatalog, fileSize);
  for (const plan of refs) inventory.push(await measureRefLayer(plan, openCatalog));
  inventory.push(await measureLiveSources());

  // Seuils mesurés : 90e percentile des objets et des octets des couches servies.
  const objectsSorted = inventory.map((l) => l.objects).filter((n) => n > 0).sort((a, b) => a - b);
  const bytesSorted = inventory.map((l) => l.bytes).filter((n) => n > 0).sort((a, b) => a - b);
  const objectsP90 = quantile(objectsSorted, 0.9);
  const bytesP90 = quantile(bytesSorted, 0.9);
  const bytesMedian = quantile(bytesSorted, 0.5);
  for (const layer of inventory) {
    const byObjects = layer.objects >= objectsP90 && layer.bytes >= bytesMedian;
    const byBytes = layer.bytes >= bytesP90;
    layer.heavy = Boolean(byObjects || byBytes);
    layer.heavyReasons = [];
    if (byBytes) layer.heavyReasons.push(`octets ${layer.bytes} >= P90 ${bytesP90}`);
    if (byObjects) layer.heavyReasons.push(`objets ${layer.objects} >= P90 ${objectsP90}`);
    layer.zoneCapable = layer.heavy && layer.spatial && layer.kind !== 'records';
  }

  const config = {
    schema: 1,
    method: {
      inventory: 'octets = taille des fichiers servis ; objets = somme des poids réels lus dans les données ; aucune valeur déclarée recopiée.',
      heavy: `lourde si octets >= P90 mesuré (${bytesP90}) ou (objets >= P90 mesuré (${objectsP90}) et octets >= médiane (${bytesMedian})).`,
      baseGrid: 'maille publiée par la source sinon maille mondiale la plus fine sous ' + MAX_BASE_CELLS + ' cellules, plancher 0,005° pour que le niveau de base soit atteint au zoom rue (~3 600).',
      zoneSize: 'maille de base × 2^k ; k choisi pour qu’une zone fasse environ ' + 'targetPx' + ' px sur la projection de la carte, quel que soit le pays.',
      detail: 'passage en points/forms au niveau de base quand le nombre d’enregistrements à dessiner dans la vue tient sous detailThreshold, calculé par couche depuis la taille JSON mesurée d’un enregistrement et un budget de réponse de ' + DETAIL_TARGET_BYTES + ' octets.',
    },
    thresholds: {objectsP90, bytesP90, bytesMedian, detailTargetBytes: DETAIL_TARGET_BYTES, zoneTargetBytes: ZONE_TARGET_BYTES, maxBaseCells: MAX_BASE_CELLS, shardSpan: SHARD_SPAN},
    projection: {referenceViewport: [1280, 800], pxPerDegPerZoom: Number(((Math.min(1280 * 0.46, 800 * 0.43) * 1.85) / 180).toFixed(4))},
  };

  const heavyLayers = inventory.filter((l) => l.heavy).sort((a, b) => b.bytes - a.bytes);
  const zoneManifests = [];
  for (const layer of heavyLayers) {
    if (!layer.zoneCapable) continue;
    const {records} = await readLayerRecords(layer);
    const spatialRecords = records.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    if (!spatialRecords.length) { layer.zoneCapable = false; continue; }
    const manifest = await buildLayer(layer, spatialRecords, config);
    zoneManifests.push({id: layer.id, basePas: manifest.basePas, tiles: manifest.tiles.length, cells: manifest.totals.cells, detailThreshold: manifest.detailThreshold});
    layer.basePas = manifest.basePas;
    layer.cells = manifest.totals.cells;
    layer.detailThreshold = manifest.detailThreshold;
  }
  // Les couches lourdes non spatiales ou externes restent sans index de zones.
  for (const layer of inventory) {
    if (!layer.heavy) layer.zoneCapable = false;
  }

  const serial = JSON.stringify(inventory);
  const sha = createHash('sha256').update(serial).digest('hex');
  const inventoryOut = {
    schema: 1,
    sha256: sha,
    counts: {
      layers: inventory.length,
      catalog: inventory.filter((l) => l.source === 'catalog').length,
      referentiels: inventory.filter((l) => l.source === 'referentiel').length,
      liveSources: inventory.filter((l) => l.source === 'flux').length,
      heavy: heavyLayers.length,
      zoneCapable: zoneManifests.length,
    },
    config,
    layers: inventory.map((l) => ({
      id: l.id,
      source: l.source,
      label: l.label,
      unit: l.unit,
      kind: l.kind,
      spatial: l.spatial,
      bytes: l.bytes,
      objects: l.objects,
      files: l.files.length,
      heavy: l.heavy,
      heavyReasons: l.heavyReasons,
      zoneCapable: l.zoneCapable,
      basePas: l.basePas ?? null,
      cells: l.cells ?? null,
      detailThreshold: l.detailThreshold ?? null,
    })),
  };
  await writeFile(join(OUT, 'config.json'), JSON.stringify(config, null, 2));
  await writeFile(join(OUT, 'inventory.json'), JSON.stringify(inventoryOut));
  console.log(JSON.stringify({
    counts: inventoryOut.counts,
    thresholds: config.thresholds,
    inventorySha: sha,
    zoneLayers: zoneManifests.sort((a, b) => b.cells - a.cells),
    heavyNonSpatial: heavyLayers.filter((l) => !l.zoneCapable).map((l) => ({id: l.id, objects: l.objects, bytes: l.bytes, kind: l.kind})),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

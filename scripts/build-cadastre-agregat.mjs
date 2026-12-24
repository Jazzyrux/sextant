// Construit l'agrégat cadastre + PLU par commune, hors Worker, à partir du jeu complet
// des parcelles Etalab (GeoJSON gzip par commune) et de l'API Carto GPU (IGN).
// Usage :
//   node scripts/build-cadastre-agregat.mjs --dept 45 --communes "Orléans,Olivet"
//   node scripts/build-cadastre-agregat.mjs --dept 45 --all
// Sortie : public/atlas/referentiels/cadastre/agregat-<dept>.json (fusion avec l'existant).
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
}
const dept = String(arg('dept') || '').trim();
const all = args.includes('--all');
const names = (arg('communes') || '').split(',').map((s) => s.trim()).filter(Boolean);
const seuilRef = Number(arg('seuil') || 3000);
if (!dept) {
  console.error('Département obligatoire : --dept 45');
  process.exit(1);
}
if (!all && !names.length) {
  console.error('Préciser --communes "Nom1,Nom2" ou --all');
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[-\s]+/g, ' ').trim();

function median(values) {
  const arr = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

const geoUrl = `https://geo.api.gouv.fr/departements/${encodeURIComponent(dept)}/communes?fields=nom,code,centre,population&format=json`;
const geoRes = await fetch(geoUrl, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (cadastre-agregat)' } });
if (!geoRes.ok) throw new Error(`geo.api.gouv.fr HTTP ${geoRes.status}`);
const allCommunes = await geoRes.json();
let targets = allCommunes;
if (!all) {
  const wanted = new Set(names.map(norm));
  targets = allCommunes.filter((c) => wanted.has(norm(c.nom)));
  if (!targets.length) throw new Error(`Aucune commune trouvée pour : ${names.join(', ')}`);
}

const outPath = path.join('public', 'atlas', 'referentiels', 'cadastre', `agregat-${dept}.json`);
let aggregate = {
  schema: 1,
  dept,
  updatedAt: today,
  sources: {
    cadastre: {
      nom: 'Cadastre Etalab — parcelles par commune (GeoJSON gzip)',
      editeur: 'Etalab / Direction générale des Finances publiques (DGFiP)',
      endpoint: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/{dept}/{code}/cadastre-{code}-parcelles.json.gz',
      licence: 'Licence Ouverte 2.0',
    },
    plu: {
      nom: 'API Carto — GPU zone-urba (PLU/PLUi)',
      editeur: 'IGN / DGALN — Géoportail de l’urbanisme',
      endpoint: 'https://apicarto.ign.fr/api/gpu/zone-urba',
      licence: 'Licence Ouverte 2.0',
    },
  },
  communes: {},
};
try {
  const existing = JSON.parse(await fs.readFile(outPath, 'utf8'));
  if (existing?.communes) aggregate = { ...aggregate, ...existing, updatedAt: today, sources: { ...aggregate.sources, ...(existing.sources || {}) } };
} catch { /* premier fichier */ }

async function fetchGzipGeoJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
    const res = await fetch(url, { headers: { 'User-Agent': 'ATLAS/1.0 (cadastre-agregat)', Accept: 'application/json, application/gzip, */*' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const raw = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
    return JSON.parse(raw.toString('utf8'));
  }
  throw new Error('lecture cadastre impossible');
}

async function mesureCadastre(c) {
  const code = String(c.code);
  const d = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2);
  const url = `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${d}/${code}/cadastre-${code}-parcelles.json.gz`;
  const geo = await fetchGzipGeoJson(url);
  const features = Array.isArray(geo?.features) ? geo.features : [];
  const surfaces = features.map((f) => Number(f?.properties?.contenance)).filter((n) => Number.isFinite(n) && n > 0);
  if (!surfaces.length) throw new Error('aucune contenance dans le fichier');
  return {
    total: surfaces.length,
    conformesSeuils: { [String(seuilRef)]: surfaces.filter((n) => n >= seuilRef).length },
    medianeM2: median(surfaces),
    maxM2: Math.max(...surfaces),
    totalM2: surfaces.reduce((a, b) => a + b, 0),
    moyenneM2: surfaces.reduce((a, b) => a + b, 0) / surfaces.length,
    readAt: today,
    source: 'Cadastre Etalab (DGFiP), GeoJSON gzip par commune, jeu complet des parcelles',
    url,
    error: null,
  };
}

async function mesurePlu(c) {
  const coords = c.centre?.coordinates;
  const endpoint = 'https://apicarto.ign.fr/api/gpu/zone-urba';
  if (!Array.isArray(coords)) return { zone: null, libelle: null, typezone: null, statut: null, date: null, readAt: today, source: 'API Carto GPU (IGN)', endpoint, url: endpoint, error: 'centre de commune absent' };
  const point = { lon: Number(coords[0]), lat: Number(coords[1]) };
  const url = `${endpoint}?geom=${encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [point.lon, point.lat] }))}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (cadastre-agregat)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const f = Array.isArray(data?.features) ? data.features[0] : null;
      if (!f) return { zone: null, libelle: null, typezone: null, statut: null, date: null, partition: null, readAt: today, source: 'API Carto GPU (IGN)', endpoint, url, point, error: 'aucun zonage PLU/GPU au chef-lieu' };
      const p = f.properties || {};
      return { zone: p.libelle || p.libelle_zone || null, libelle: p.libelong || null, typezone: p.typezone || null, statut: p.gpu_status || null, date: p.datvalid || null, partition: p.partition || null, readAt: today, source: 'API Carto GPU (IGN)', endpoint, url, point, error: null };
    } catch (e) {
      if (attempt === 2) return { zone: null, libelle: null, typezone: null, statut: null, date: null, partition: null, readAt: today, source: 'API Carto GPU (IGN)', endpoint, url, point, error: String(e?.message || e) };
    }
  }
  return null;
}

let done = 0;
for (const c of targets) {
  const code = String(c.code);
  const prev = aggregate.communes[code] || {};
  const [cadastre, plu] = await Promise.all([
    mesureCadastre(c).catch((e) => ({ ...(prev.cadastre || {}), total: null, readAt: today, error: String(e?.message || e) })),
    mesurePlu(c),
  ]);
  aggregate.communes[code] = { code, nom: c.nom, dept, population: c.population ?? null, cadastre, plu };
  done += 1;
  console.log(`${done}/${targets.length} ${c.nom} (${code}) : ${cadastre.total ?? 'non mesuré'} parcelles, ≥ ${seuilRef} m² : ${cadastre.conformesSeuils?.[String(seuilRef)] ?? '?'}, PLU ${plu?.zone || plu?.error || '?'}`);
}
aggregate.updatedAt = today;
await fs.mkdir(path.dirname(outPath), { recursive: true });
await fs.writeFile(outPath, JSON.stringify(aggregate, null, 1));
console.log(`écrit ${outPath} — ${Object.keys(aggregate.communes).length} commune(s) dans l'agrégat`);

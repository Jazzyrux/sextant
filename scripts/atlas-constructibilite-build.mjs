// Étape 79 — précalcul hors requête du parcellaire cadastral et du zonage GPU par commune.
// Lit le jeu complet des parcelles Etalab (GeoJSON gzip par commune) et le WFS GPU
// (wfs_du:zone_urba, polygones réels) ; écrit un agrégat compact par département dans
// public/atlas/referentiels/constructibilite/agregat-<dept>.json.
// Usage :
//   node scripts/atlas-constructibilite-build.mjs --dept 24
//   node scripts/atlas-constructibilite-build.mjs --all --shard 0/4
//   node scripts/atlas-constructibilite-build.mjs --dept 24 --sans-zones
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const arg = (nom, def = null) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const deptArg = String(arg('dept') || '').trim().toUpperCase();
const all = args.includes('--all');
const sansZones = args.includes('--sans-zones');
const seuil = Number(arg('seuil', 3000));
const CONCURRENCY = Math.max(1, Number(arg('concurrency', 10)));
const shardRaw = arg('shard', '0/1'); const [shardI, shardN] = shardRaw.split('/').map(Number);
const today = new Date().toISOString().slice(0, 10);
const OUT_DIR = path.join('public', 'atlas', 'referentiels', 'constructibilite');
const CADASTRE = (code) => { const d = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2); return `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${d}/${code}/cadastre-${code}-parcelles.json.gz`; };
const WFS = 'https://data.geopf.fr/wfs/ows';
const GPU_WFS = 'https://data.geopf.fr/wfs/ows';

const DEPTS = ['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15','16','17','18','19','2A','2B',...Array.from({ length: 75 }, (_, i) => String(i + 21).padStart(2, '0')), '971','972','973','974','975','976','977','978','984','986','987','988'];

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchRetry(url, opts = {}, tries = 3, timeout = 90000) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; if ([404, 400].includes(res.status)) throw e; if (i < tries - 1) { await pause(600 * (i + 1)); continue; } throw e; }
      return res;
    } catch (e) { last = e; if (e.status === 404 || e.status === 400) throw e; if (i < tries - 1) await pause(700 * (i + 1)); }
  }
  throw last;
}

function median(values) { const a = values.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }

function ringCentroid(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length - 1; i++) { const [x0, y0] = ring[i]; const [x1, y1] = ring[i + 1]; const c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  if (Math.abs(a) < 1e-14) { const n = ring.length - 1; let sx = 0, sy = 0; for (let i = 0; i < n; i++) { sx += ring[i][0]; sy += ring[i][1]; } return [sx / n, sy / n]; }
  return [cx / (3 * a), cy / (3 * a)];
}
function centroidOf(geometry) {
  const g = geometry; if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  if (!polys.length) return null;
  let best = null, bestArea = -1;
  for (const poly of polys) {
    const ring = poly?.[0]; if (!Array.isArray(ring) || ring.length < 4) continue;
    let area = 0; for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    area = Math.abs(area) / 2; const c = ringCentroid(ring); if (c && area > bestArea) { best = c; bestArea = area; }
  }
  return best;
}
function bboxOfGeometry(g) {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const walk = (v) => { if (!Array.isArray(v)) return; if (typeof v[0] === 'number' && typeof v[1] === 'number') { const [x, y] = v; if (Number.isFinite(x) && Number.isFinite(y)) { if (x < minLon) minLon = x; if (x > maxLon) maxLon = x; if (y < minLat) minLat = y; if (y > maxLat) maxLat = y; } return; } for (const z of v) walk(z); };
  walk(g?.coordinates); return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
}
function pointInRing(pt, ring) {
  let inside = false; const [x, y] = pt;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}
function pointInPolygon(pt, geometry) {
  if (!geometry) return false;
  if (geometry.type === 'Polygon') return geometry.coordinates.some((ring, i) => i === 0 ? pointInRing(pt, ring) : false) && !geometry.coordinates.slice(1).some((h) => pointInRing(pt, h));
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.some((poly) => pointInRing(pt, poly[0]) && !poly.slice(1).some((h) => pointInRing(pt, h)));
  return false;
}
function polyAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return 0;
  let area = 0; const latMoy = ring.reduce((s, p) => s + p[1], 0) / ring.length; const k = Math.cos(latMoy * Math.PI / 180);
  for (let i = 0; i < ring.length - 1; i++) { const [x0, y0] = ring[i], [x1, y1] = ring[i + 1]; area += (x0 * 111320 * k) * (y1 * 110540) - (x1 * 111320 * k) * (y0 * 110540); }
  return Math.abs(area) / 2;
}

async function zonesPourCommune(bbox) {
  if (!bbox) return { publie: false, raison: 'emprise parcellaire absente', zones: [] };
  const [w, s, e, n] = bbox; const pad = 0.002;
  const url = `${GPU_WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent('wfs_du:zone_urba')}&SRSNAME=EPSG:4326&outputFormat=application/json&COUNT=1000&bbox=${[w - pad, s - pad, e + pad, n + pad].join(',')},EPSG:4326`;
  try {
    const res = await fetchRetry(url, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (constructibilite)' } }, 3, 60000);
    const j = await res.json(); const feats = Array.isArray(j.features) ? j.features : [];
    const zones = feats.map((f) => ({ libelle: f.properties?.libelle || f.properties?.typezone || '?', libelleLong: f.properties?.libelong || null, typezone: String(f.properties?.typezone || '').toUpperCase() || null, partition: f.properties?.partition || null, date: f.properties?.datvalid ? String(f.properties.datvalid).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : (String(f.properties?.gpu_timestamp || '').slice(0, 10) || null), geometry: f.geometry }));
    return { publie: zones.length > 0, zones, url };
  } catch (e) { return { publie: false, raison: `WFS GPU zone_urba : ${String(e?.message || e).slice(0, 160)}`, zones: [], url }; }
}

async function traiterCommune(c) {
  const code = String(c.code); const dept = c.dept;
  const out = { code, nom: c.nom || '', dept, population: c.population ?? null, parcelles: null, zones: null };
  let feats = [];
  try {
    const res = await fetchRetry(CADASTRE(code), { headers: { 'User-Agent': 'ATLAS/1.0 (constructibilite)', Accept: 'application/json, application/gzip, */*' } }, 3, 90000);
    const buf = Buffer.from(await res.arrayBuffer());
    const raw = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
    const geo = JSON.parse(raw.toString('utf8'));
    feats = Array.isArray(geo?.features) ? geo.features : [];
    const surfaces = []; let bbox = [Infinity, Infinity, -Infinity, -Infinity]; const points = [];
    for (const f of feats) {
      const s = Number(f?.properties?.contenance);
      if (Number.isFinite(s) && s > 0) surfaces.push(s);
      const g = f?.geometry; const bb = bboxOfGeometry(g); if (bb) { if (bb[0] < bbox[0]) bbox[0] = bb[0]; if (bb[1] < bbox[1]) bbox[1] = bb[1]; if (bb[2] > bbox[2]) bbox[2] = bb[2]; if (bb[3] > bbox[3]) bbox[3] = bb[3]; }
      const pt = centroidOf(g); if (pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) points.push({ pt, s: Number.isFinite(s) ? s : 0, section: f.properties?.section || null, numero: f.properties?.numero || null, id: f?.id || null });
    }
    const totalM2 = surfaces.reduce((a, b) => a + b, 0);
    out.parcelles = { total: surfaces.length, medianeM2: median(surfaces), maxM2: surfaces.length ? Math.max(...surfaces) : null, totalM2, auDessusSeuil: surfaces.filter((n) => n >= seuil).length, seuil, echelle: 'commune', source: 'Cadastre Etalab (DGFiP) — GeoJSON complet des parcelles par commune', url: CADASTRE(code), date: today, error: null };
    if (!sansZones) {
      const zr = await zonesPourCommune(Number.isFinite(bbox[0]) ? bbox : null);
      if (zr.publie) {
        const rep = {}; let assignees = 0;
        const zones = zr.zones.filter((z) => z.geometry && z.typezone);
        for (const z of zones) { const k = z.typezone; rep[k] ??= { parcelles: 0, surfaceM2: 0, zones: [] }; }
        for (const p of points) {
          for (const z of zones) {
            if (!pointInPolygon(p.pt, z.geometry)) continue;
            const k = z.typezone; rep[k].parcelles += 1; rep[k].surfaceM2 += p.s; assignees += 1;
            const nomZone = `${z.libelle}${z.typezone ? ` (${z.typezone})` : ''}`;
            if (!rep[k].zones.includes(nomZone)) rep[k].zones.push(nomZone);
            break;
          }
        }
        out.zones = { publie: true, echelle: 'commune', source: 'API Carto GPU / WFS wfs_du:zone_urba (IGN / DGALN) — polygones réels', url: zr.url, date: zones.map((z) => z.date).filter(Boolean).sort().at(-1) || today, parcellesAssignees: assignees, parcellesNonAssignees: points.length - assignees, repartition: rep, zones: zones.length, error: null };
      } else {
        out.zones = { publie: false, echelle: 'commune', source: 'API Carto GPU / WFS wfs_du:zone_urba (IGN / DGALN)', url: zr.url || null, date: today, raison: zr.raison || 'zonage non publié pour cette commune', repartition: null };
      }
    }
  } catch (e) {
    out.parcelles = { total: null, medianeM2: null, maxM2: null, totalM2: null, auDessusSeuil: null, seuil, echelle: 'commune', source: 'Cadastre Etalab (DGFiP)', url: CADASTRE(code), date: today, error: String(e?.message || e).slice(0, 200) };
    if (!out.zones) out.zones = { publie: false, echelle: 'commune', source: 'API Carto GPU / WFS wfs_du:zone_urba (IGN / DGALN)', date: today, raison: 'parcellaire indisponible', repartition: null };
  }
  return out;
}

async function chargerCommunesDept(dept) {
  const url = `https://geo.api.gouv.fr/departements/${encodeURIComponent(dept)}/communes?fields=nom,code,centre,population&format=json`;
  const res = await fetchRetry(url, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (constructibilite)' } });
  const list = await res.json();
  return (Array.isArray(list) ? list : []).map((c) => ({ code: String(c.code), nom: c.nom || '', dept, centre: c.centre?.coordinates || null, population: c.population ?? null }));
}

async function traiterDept(dept) {
  const outPath = path.join(OUT_DIR, `agregat-${dept}.json`);
  let existing = null; try { existing = JSON.parse(await fs.readFile(outPath, 'utf8')); } catch { /* nouveau */ }
  const communes = existing?.communes ? { ...existing.communes } : {};
  const list = await chargerCommunesDept(dept);
  let next = 0; let done = 0; let errors = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, async () => {
    while (true) { const i = next++; if (i >= list.length) break; const c = list[i]; const r = await traiterCommune(c); communes[c.code] = r; done++; if (r.parcelles?.error) errors++; if (done % 25 === 0) console.log(`${dept} ${done}/${list.length} parcelles=${r.parcelles?.total ?? 'ERR'} zones=${r.zones?.publie ? Object.keys(r.zones.repartition || {}).join('') : 'non'}`); }
  }));
  const doc = { schema: 1, dept, updatedAt: new Date().toISOString(), seuilM2: seuil, sources: { cadastre: { nom: 'Cadastre Etalab — parcelles par commune (GeoJSON gzip)', editeur: 'Etalab / DGFiP', endpoint: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/{dept}/{code}/cadastre-{code}-parcelles.json.gz', licence: 'Licence Ouverte 2.0' }, gpu: { nom: 'API Carto GPU / WFS wfs_du:zone_urba', editeur: 'IGN / DGALN — Géoportail de l’urbanisme', endpoint: 'https://data.geopf.fr/wfs/ows', licence: 'Licence Ouverte 2.0' }, date: today }, communes };
  await fs.mkdir(OUT_DIR, { recursive: true }); await fs.writeFile(outPath, JSON.stringify(doc));
  console.log(`DEPT ${dept} : ${Object.keys(communes).length} communes, ${errors} erreur(s) parcellaire, écrit ${outPath}`);
}

const depts = all ? DEPTS.filter((_, i) => i % shardN === shardI) : (deptArg ? [deptArg] : []);
if (!depts.length) { console.error('Utiliser --dept 24 ou --all [--shard i/n]'); process.exit(1); }
for (const d of depts) {
  try { await traiterDept(d); } catch (e) { console.error(`DEPT ${d} ÉCHEC ${e.message}`); }
}

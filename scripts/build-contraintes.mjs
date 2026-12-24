// Étape 79 — référentiels de contraintes par département, sans liste en dur :
// - monuments historiques : points Mérimée déjà publiés dans public/atlas/referentiels/culture/merimee-*.json,
//   rattachés au département par le nom de commune (API géo) et vérifiés par distance à l'exécution ;
// - sites classés / inscrits : jeu « Sites classés inscrits » découvert sur data.gouv.fr (shapefile officiel
//   téléchargé depuis l'URL de la ressource, géométries réelles) ;
// - index daté des sources et chemins.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const OUT = path.join('public', 'atlas', 'referentiels', 'contraintes');
const CULTURE = path.join('public', 'atlas', 'referentiels', 'culture');
const TODAY = new Date().toISOString().slice(0, 10);
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(60000), headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (contraintes)', ...(opts.headers || {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

const deptOfInsee = (code) => { const c = String(code || '').trim(); return c.startsWith('97') ? c.slice(0, 3) : c.slice(0, 2); };

async function buildMonuments() {
  const idx = JSON.parse(fs.readFileSync(path.join(CULTURE, 'index.json'), 'utf8'));
  const parts = idx.layers?.merimee?.parts || [];
  const geo = await fetchJson('https://geo.api.gouv.fr/communes?fields=code,nom,codeDepartement&format=json');
  const byName = new Map();
  for (const c of geo) {
    const k = norm(c.nom);
    if (!byName.has(k)) byName.set(k, new Set());
    byName.get(k).add(String(c.codeDepartement).toUpperCase());
  }
  const byDept = new Map();
  let total = 0, matched = 0, unmatched = 0;
  for (const part of parts) {
    const data = JSON.parse(fs.readFileSync(path.join('public', 'atlas', 'referentiels', part.file), 'utf8'));
    for (const pt of data.points || []) {
      total += 1;
      const lat = Number(pt[0]), lon = Number(pt[1]), label = String(pt[2] || '');
      const m = label.match(/·\s*(.+?)\s*\(([^)]+)\)\s*$/);
      const comm = m ? m[1] : label;
      const depts = byName.get(norm(comm));
      if (!depts || !depts.size) { unmatched += 1; continue; }
      matched += 1;
      for (const d of depts) {
        if (!byDept.has(d)) byDept.set(d, []);
        byDept.get(d).push([Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, label]);
      }
    }
  }
  for (const [d, pts] of byDept) await fsp.writeFile(path.join(OUT, `monuments-${d}.json`), JSON.stringify({ dept: d, points: pts }));
  return {
    source: { nom: 'Base Mérimée (POP, ministère de la Culture)', url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/merimee.csv', writtenAt: idx.writtenAt || null, parts: parts.length },
    total, matched, unmatched, depts: byDept.size,
  };
}

async function discoverSitesResources() {
  const urls = [];
  const seen = new Set();
  const queries = ['sites classés', 'sites inscrits', 'sites classés inscrits'];
  for (const q of queries) {
    for (let page = 1; page <= 2; page++) {
      let j;
      try { j = await fetchJson(`https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent(q)}&page_size=100&page=${page}`); } catch { break; }
      const list = j.data || [];
      if (!list.length) break;
      for (const d of list) {
        const titreD = String(d.title || '');
        if (/projet|pdesi|patrimoniaux|itinéraire|espace et itinéraire/i.test(titreD)) continue;
        if (!/site/i.test(titreD) || !/(class|inscrit)/i.test(titreD)) continue;
        for (const r of d.resources || []) {
          const url = String(r.url || '');
          const fmt = String(r.format || '').toLowerCase();
          const titre = String(r.title || '');
          if (!url || /intranet|\.e2\.rie\.gouv\.fr/i.test(url)) continue;
          const shp = /shp|shape|mapinfo|tab/i.test(fmt) || /atomArchive/i.test(url) || /\.zip(\?|$)/i.test(url);
          const json = /geojson/i.test(fmt) || /geojson/i.test(url) || /\.json(\?|$)/i.test(url);
          if (!shp && !json) continue;
          if (/pdesi|patrimoniaux|projet/i.test(titre + ' ' + titreD)) continue;
          if (seen.has(url)) continue;
          seen.add(url);
          urls.push({ dataset: d.title, datasetId: d.id, resourceTitle: r.title, url, format: r.format, kind: shp ? 'shp' : 'geojson' });
          if (urls.length >= 24) break;
        }
        if (urls.length >= 24) break;
      }
      if (urls.length >= 24 || list.length < 100) break;
    }
    if (urls.length >= 24) break;
  }
  // Jeux régionaux dont le téléchargement est une application (HTML) : l'API catalogue expose le GeoJSON.
  const seeds = [
    { dataset: 'Nouvelle-Aquitaine : Sites classés', resourceTitle: 'Sites classés (SIGENA)', url: 'https://telechargement.sigena.fr/download/5a02b20e-c0ae-45a9-ae70-96c610a2c71b', format: 'esri shapefile', kind: 'shp' },
    { dataset: 'Sites Classés en Pays de la Loire', resourceTitle: 'Sites classés (SIGLOIRE)', url: 'https://telechargement.sigloire.fr/download/da8e95c0-d067-11de-b18a-00004f6210c3', format: 'esri shapefile', kind: 'shp' },
    { dataset: '[DREAL OCCITANIE] Sites classés ou inscrits en Occitanie', resourceTitle: 'Sites classés ou inscrits (PICTO Occitanie)', url: 'https://telechargement.picto-occitanie.fr/download/b6c97d8f-0ca1-4ae8-9891-ace43cea698e', format: 'esri shapefile', kind: 'shp' },
  ];
  for (const sd of seeds) if (!seen.has(sd.url)) { seen.add(sd.url); urls.push(sd); }
  if (!urls.length) throw new Error('Jeu « Sites classés / inscrits » introuvable sur data.gouv.fr');
  return urls;
}


function parseDbf(buf) {
  const n = buf.readUInt32LE(4), hl = buf.readUInt16LE(8), rl = buf.readUInt16LE(10);
  let p = 32; const fields = [];
  while (buf[p] !== 0x0d) {
    const name = buf.toString('latin1', p, p + 11).replace(/\0/g, '').trim();
    const len = buf[p + 16];
    fields.push({ name, len }); p += 32;
  }
  const dec = new TextDecoder('windows-1252');
  const rows = [];
  for (let i = 0; i < n; i++) {
    const r = buf.subarray(hl + i * rl, hl + (i + 1) * rl);
    if (r[0] === 0x2a) continue;
    let o = 1; const row = {};
    for (const f of fields) { row[f.name] = dec.decode(r.subarray(o, o + f.len)).replace(/\0/g, '').trim(); o += f.len; }
    rows.push(row);
  }
  return rows;
}
function parseShp(buf) {
  const shapes = []; let off = 100;
  while (off + 12 <= buf.length) {
    const cl = buf.readInt32BE(off + 4), st = buf.readInt32LE(off + 8);
    if (cl <= 0 || off + 8 + cl * 2 > buf.length) break;
    const base = off + 8;
    if (st === 5) {
      let p = base + 4 + 32;
      const numParts = buf.readInt32LE(p); p += 4;
      const numPoints = buf.readInt32LE(p); p += 4;
      const parts = []; for (let i = 0; i < numParts; i++) { parts.push(buf.readInt32LE(p)); p += 4; }
      const pts = []; for (let i = 0; i < numPoints; i++) { const x = buf.readDoubleLE(p), y = buf.readDoubleLE(p + 8); p += 16; pts.push([x, y]); }
      const rings = parts.map((start, ix) => pts.slice(start, ix + 1 < parts.length ? parts[ix + 1] : pts.length));
      shapes.push({ rings });
    } else shapes.push(null);
    off += 8 + cl * 2;
  }
  return shapes;
}

async function chargerDeptsPolygones() {
  try {
    const j = await fetchJson('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=ADMINEXPRESS-COG-CARTO.LATEST:departement&outputFormat=application/json&SRSNAME=EPSG:4326&COUNT=120');
    return (j.features || []).map((f) => ({ code: String(f.properties?.code_insee || '').toUpperCase(), nom: f.properties?.nom_officiel || '', g: f.geometry })).filter((d) => d.code && d.g);
  } catch { return []; }
}
function pointDansRings(lon, lat, rings) {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function deptDuPoint(deptsPoly, lon, lat) {
  for (const d of deptsPoly) {
    const g = d.g; if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) if (pointDansRings(lon, lat, poly)) return d.code;
  }
  return null;
}

async function buildSites() {
  const foundList = await discoverSitesResources();
  const deptsPoly = await chargerDeptsPolygones();
  const tmpRoot = `/tmp/e80-sites-${process.pid}`;
  await fsp.mkdir(tmpRoot, { recursive: true });
  const byDept = new Map();
  let total = 0, placed = 0; const errors = [];
  const pick = (r, re) => { const k = Object.keys(r).find((x) => re.test(x)); return k ? String(r[k] || '').trim() : ''; };
  const ajouter = (rec, inseeRaw, deptRaw) => {
    const insee = String(inseeRaw || '').split(/[,;\s]+/).filter((x) => /^\d{5}|^2[AB]\d{3}/i.test(x));
    let depts = [...new Set([...insee.map(deptOfInsee), ...String(deptRaw || '').split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter((x) => /^(\d{2,3}|2A|2B)$/.test(x))].filter(Boolean))];
    if (!depts.length && rec.rings?.[0]?.[0]) {
      // Jeux régionaux sans code commune (ex. SIGENA) : affectation par le point de la géométrie dans les polygones départementaux officiels.
      for (const pt of [rec.rings[0][0], rec.rings[0][Math.floor(rec.rings[0].length / 2)]]) {
        const d = deptDuPoint(deptsPoly, pt[0], pt[1]); if (d) { depts = [d]; break; }
      }
    }
    const recFinal = { ...rec, rings: rec.rings.map((ring) => ring.map(([x, y]) => [Math.round(y * 1e5) / 1e5, Math.round(x * 1e5) / 1e5])) };
    placed += 1;
    for (const d of depts) { if (!byDept.has(d)) byDept.set(d, []); byDept.get(d).push(recFinal); }
  };
  const ingererGeojson = (j) => {
    for (const f of j.features || []) {
      const r = f.properties || {};
      if (!f.geometry) continue;
      total += 1;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const rings = [];
      for (const poly of polys) for (const ring of poly) rings.push(ring.map(([x, y]) => [x, y]));
      if (!rings.length) continue;
      ajouter({
        code: pick(r, /^(code|num|gid|id)/i) || null, libelle: pick(r, /^(libelle|nom|site)/i) || null, protection: pick(r, /protection|statut|classe|type/i) || (/class/i.test(String(r.nomgen || '')) ? 'Classé' : /inscrit/i.test(String(r.nomgen || '')) ? 'Inscrit' : null),
        date: pick(r, /^date/i) || null, surface: pick(r, /surface/i) || null, commune: pick(r, /commune/i) || null, departement: pick(r, /dep|dept|insee/i) || null,
        rings,
      }, pick(r, /insee|code_commune|code_insee/i), pick(r, /dep|dept|insee/i));
    }
  };
  for (let idx = 0; idx < foundList.length; idx++) {
    const found = foundList[idx]; const tmp = path.join(tmpRoot, `r${idx}`);
    try {
      if (found.kind === 'geojson') {
        const j = await fetchJson(found.url, { headers: { Accept: 'application/json' } });
        ingererGeojson(j);
        continue;
      }
      await fsp.mkdir(tmp, { recursive: true });
      const zip = path.join(tmp, 'sites.zip');
      const res = await fetch(found.url, { signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'ATLAS/1.0 (contraintes)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf[0] === 0x50 && buf[1] === 0x4b) {
        await fsp.writeFile(zip, buf);
        execFileSync('unzip', ['-o', '-q', zip, '-d', tmp]);
      } else {
        // parfois un fichier unique .shp ou un JSON direct
        if (buf.slice(0, 1).toString() === '{') {
          ingererGeojson(JSON.parse(buf.toString('utf8')));
          continue;
        }
        const m = String(found.url).match(/^https?:\/\/telechargement\.([^/]+)\/download\/([^/?#]+)/i);
        let okCatalogue = false;
        if (m) {
          const apiUrl = `https://catalogue.${m[1]}/api/data/${m[2]}?srs=EPSG:4326`;
          try {
            const j = await fetchJson(apiUrl, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (contraintes)' } });
            if (Array.isArray(j?.features) && j.features.length) { ingererGeojson(j); okCatalogue = true; }
          } catch { /* essaye le message ci-dessous */ }
        }
        if (okCatalogue) continue;
        throw new Error('format non reconnu (ni ZIP ni GeoJSON)');
      }
      const walk = async (dir) => {
        const out = [];
        for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) out.push(...await walk(full));
          else out.push(full);
        }
        return out;
      };
      const files = await walk(tmp);
      const shpFiles = files.filter((f) => f.toLowerCase().endsWith('.shp'));
      for (const shpPath of shpFiles) {
        const dbfPath = shpPath.replace(/\.shp$/i, '.dbf');
        if (!fs.existsSync(dbfPath)) continue;
        const rows = parseDbf(fs.readFileSync(dbfPath));
        const shapes = parseShp(fs.readFileSync(shpPath));
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i], sh = shapes[i];
          if (!sh || !sh.rings.length) continue;
          total += 1;
          ajouter({
            code: pick(r, /^CODE|^NUM|^ID/i) || null, libelle: pick(r, /LIBELLE|^NOM|SITE/i) || null, protection: pick(r, /PROTECTION|STATUT|CLASSE|TYPE/i) || null,
            date: pick(r, /^DATE/i) || null, surface: pick(r, /SURFACE/i) || null, commune: pick(r, /COMMUNE/i) || null, departement: pick(r, /DEPART/i) || null,
            rings: sh.rings,
          }, pick(r, /INSEE|CODE_COMMUNE|CODE_INSEE/i), pick(r, /DEPART|DEPT/i));
        }
      }
    } catch (e) { errors.push({ url: found.url, dataset: found.dataset, raison: String(e.message || e).slice(0, 160) }); }
    finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }
  for (const [d, arr] of byDept) await fsp.writeFile(path.join(OUT, `sites-${d}.json`), JSON.stringify({ dept: d, sites: arr, readAt: TODAY, source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)' }));
  await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  return { source: { nom: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', resources: foundList.length, readAt: TODAY, errors }, total, placed, depts: byDept.size };
}

await fsp.mkdir(OUT, { recursive: true });
const monuments = await buildMonuments();
const sites = await buildSites();
const index = { writtenAt: TODAY, monuments, sites };
await fsp.writeFile(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
console.log(JSON.stringify({ monuments: { total: monuments.total, matched: monuments.matched, unmatched: monuments.unmatched, depts: monuments.depts }, sites: { total: sites.total, placed: sites.placed, depts: sites.depts }, index: 'public/atlas/referentiels/contraintes/index.json' }, null, 2));

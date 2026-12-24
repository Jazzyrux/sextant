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

async function discoverSitesUrl() {
  const j = await fetchJson(`https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent('Sites classés inscrits')}&page_size=8`);
  for (const d of j.data || []) {
    for (const r of d.resources || []) {
      const url = r.url || '';
      if (/shp|shapefile/i.test(String(r.format || '')) && /atomArchive/i.test(url) && /internet/i.test(r.title || '')) {
        return { dataset: d.title, datasetId: d.id, resourceTitle: r.title, url, format: r.format };
      }
    }
  }
  throw new Error('Jeu « Sites classés inscrits » introuvable sur data.gouv.fr (ressource shapefile)');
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
      const rings = parts.map((start, idx) => pts.slice(start, idx + 1 < parts.length ? parts[idx + 1] : pts.length));
      shapes.push({ rings });
    } else shapes.push(null);
    off += 8 + cl * 2;
  }
  return shapes;
}
async function buildSites() {
  const found = await discoverSitesUrl();
  const tmp = `/tmp/e79-sites-${process.pid}`;
  await fsp.mkdir(tmp, { recursive: true });
  const zip = path.join(tmp, 'sites.zip');
  const res = await fetch(found.url, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'ATLAS/1.0 (contraintes)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} téléchargement sites`);
  await fsp.writeFile(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync('unzip', ['-o', '-q', zip, '-d', tmp]);
  const dir = path.join(tmp, 'dataset');
  const files = fs.readdirSync(dir);
  const shpName = files.find((f) => f.toLowerCase().endsWith('.shp'));
  const dbfName = files.find((f) => f.toLowerCase().endsWith('.dbf'));
  const rows = parseDbf(fs.readFileSync(path.join(dir, dbfName)));
  const shapes = parseShp(fs.readFileSync(path.join(dir, shpName)));
  const byDept = new Map();
  let placed = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], sh = shapes[i];
    if (!sh || !sh.rings.length) continue;
    const insee = String(r.INSEE || '').split(/[,\s]+/).filter((x) => /^\d{5}|^2[AB]\d{3}/i.test(x));
    const depts = [...new Set(insee.map(deptOfInsee).filter(Boolean))];
    const rec = {
      code: r.CODE || null, libelle: r.LIBELLE || null, protection: r.PROTECTION || null, date: r.DATE || null,
      surface: r.SURFACE || null, commune: r.COMMUNE || null, departement: r.DEPARTEMEN || null,
      rings: sh.rings.map((ring) => ring.map(([x, y]) => [Math.round(y * 1e5) / 1e5, Math.round(x * 1e5) / 1e5])),
    };
    placed += 1;
    for (const d of depts) {
      if (!byDept.has(d)) byDept.set(d, []);
      byDept.get(d).push(rec);
    }
  }
  for (const [d, arr] of byDept) await fsp.writeFile(path.join(OUT, `sites-${d}.json`), JSON.stringify({ dept: d, sites: arr }));
  await fsp.rm(tmp, { recursive: true, force: true });
  return { source: { nom: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', dataset: found.dataset, datasetId: found.datasetId, resourceTitle: found.resourceTitle, url: found.url, format: found.format, readAt: TODAY }, total: rows.length, placed, depts: byDept.size };
}

await fsp.mkdir(OUT, { recursive: true });
const monuments = await buildMonuments();
const sites = await buildSites();
const index = { writtenAt: TODAY, monuments, sites };
await fsp.writeFile(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
console.log(JSON.stringify({ monuments: { total: monuments.total, matched: monuments.matched, unmatched: monuments.unmatched, depts: monuments.depts }, sites: { total: sites.total, placed: sites.placed, depts: sites.depts }, index: 'public/atlas/referentiels/contraintes/index.json' }, null, 2));

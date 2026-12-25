// Étape 88 — précalcul hors requête des packs dossier par commune.
// Lit les sources lourdes (cadastre Etalab/WFS, zonage GPU, packs contraintes départementaux)
// une seule fois, calcule le dossier complet, et écrit un pack compact par commune +
// un index par département. La requête normale ne fait plus que lire ce pack (ou un repli daté).
// Zéro hardcode : codes fournis par fichier, tirage aléatoire geo.api.gouv.fr, ou liste demandée.
// Usage :
//   node scripts/atlas-etape88-packs.mjs --codes-file capteurs/codes.txt [--out-dir public/...]
//   node scripts/atlas-etape88-packs.mjs --seed 2026122591 --count 100
//   node scripts/atlas-etape88-packs.mjs --codes 76001,17063
import fs from 'node:fs';
import path from 'node:path';
import { repondreConstructibilite } from './atlas-constructibilite.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const CODES = arg('codes', '').split(',').map((s) => s.trim()).filter(Boolean);
const CODES_FILE = arg('codes-file', '');
const SEED = Number(arg('seed', 0));
const COUNT = Number(arg('count', 0));
const CONCURRENCY = Math.max(1, Math.min(6, Number(arg('concurrency', 2))));
const PAUSE_MS = Math.max(0, Number(arg('pause-ms', 250)));
const OUT_DIR = arg('out-dir', 'public/atlas/referentiels/constructibilite/packs');
const INDEX_DIR = arg('index-dir', 'public/atlas/referentiels/constructibilite');
const JOURNAL = arg('journal', 'captures/e88-packs-journal.json');
const SEUIL = Number(arg('seuil', 3000));
const TODAY = new Date().toISOString().slice(0, 10);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function codesDepuisGraine(seed, count) {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json', { signal: AbortSignal.timeout(60000) });
  const all = await res.json();
  const rnd = mulberry32(seed);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, count).map((c) => c.code);
}
async function infosCommune(code) {
  const d = String(code).startsWith('97') ? String(code).slice(0, 3) : String(code).slice(0, 2);
  const off = path.join('public/atlas/referentiels/officiel', `officiel-${d}.json`);
  let c = null;
  try { c = JSON.parse(fs.readFileSync(off, 'utf8'))?.constructibilite?.communes?.[code] || null; } catch { /* pack absent */ }
  let lat = null, lon = null;
  try {
    const res = await fetch(`https://geo.api.gouv.fr/communes/${code}?fields=nom,code,codeDepartement,population,centre`, { signal: AbortSignal.timeout(20000) });
    if (res.ok) { const g = await res.json(); lat = g.centre?.coordinates?.[1] ?? null; lon = g.centre?.coordinates?.[0] ?? null; c = { ...(c || {}), nom: c?.nom || g.nom, population: c?.population ?? g.population ?? null }; }
  } catch { /* centre absent : les sources liront l'archive */ }
  return { code: String(code), nom: c?.nom || '', dept: c?.dept || d, population: c?.population ?? null, lat, lon };
}
function pickDetail(r) {
  const keys = ['commune', 'date', 'seuil', 'parcelles', 'zones', 'ppr', 'contraintes', 'contraintesCommune', 'sourcesContraintes', 'sites', 'classementAvant', 'classement', 'verdicts', 'exclus', 'changement', 'polygones', 'detailComplet', 'parcellesLues', 'blocages'];
  const out = {};
  for (const k of keys) if (r?.[k] !== undefined) out[k] = r[k];
  return out;
}
async function construire(info) {
  const env = {
    ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; const f = path.join('public', p); if (!fs.existsSync(f)) return new Response('not found', { status: 404 }); return new Response(fs.readFileSync(f), { status: 200, headers: { 'content-type': 'application/json' } }); } },
  };
  const dossier = { bestCode: info.code, rows: [{ code: info.code, nom: info.nom, dept: info.dept, population: info.population, centre: { lat: info.lat, lon: info.lon } }] };
  const r = await repondreConstructibilite({ question: 'Précalcul du dossier complet (seuil générique)', dossier, seuil: SEUIL }, { env, requestUrl: 'https://atlas.local/', autoriserDirect: true, maxNet: 10 });
  if (r?.ok === false) throw new Error(String(r.texte || r.error || 'échec du précalcul').slice(0, 180));
  const detail = pickDetail(r);
  if (String(detail.commune?.code) !== String(info.code)) throw new Error('code commune incohérent dans le calcul');
  const pack = { schema: 'atlas-dossier-pack-v88', code: info.code, dept: info.dept, date: detail.date || TODAY, seuil: SEUIL, source: 'Pack dossier précalculé hors requête (cadastre Etalab/WFS, zonage GPU, contraintes précalculées)', urls: { cadastre: detail.parcelles?.url || null, zone: detail.zones?.url || null }, detail };
  const dir = path.join(OUT_DIR, info.dept);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${info.code}.json`);
  fs.writeFileSync(file, JSON.stringify(pack));
  const idxFile = path.join(INDEX_DIR, `packs-index-${info.dept}.json`);
  let idx = { schema: 'atlas-dossier-packs-index-v88', dept: info.dept, date: TODAY, source: 'Index des packs dossier précalculés par commune', communes: {} };
  try { const old = JSON.parse(fs.readFileSync(idxFile, 'utf8')); if (old?.schema === idx.schema) idx = old; } catch { /* index neuf */ }
  idx.date = TODAY;
  idx.communes[info.code] = {
    code: info.code, nom: info.nom, date: pack.date, fichier: `/atlas/referentiels/constructibilite/packs/${info.dept}/${info.code}.json`,
    bytes: fs.statSync(file).size, seuil: SEUIL,
    parcelles: detail.parcelles?.total ?? null, auDessusSeuil: detail.parcelles?.auDessusSeuil ?? null,
    candidats: (detail.classementAvant || []).length, verdicts: (detail.classementAvant || []).length > 0,
    detailComplet: !!detail.detailComplet,
  };
  fs.writeFileSync(idxFile, JSON.stringify(idx));
  return { ...idx.communes[info.code], verdicts: idx.communes[info.code].verdicts, sousRequetes: r.sousRequetes, urls: pack.urls };
}

let codes = CODES;
if (CODES_FILE) codes.push(...fs.readFileSync(CODES_FILE, 'utf8').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean));
if (SEED && COUNT) codes.push(...await codesDepuisGraine(SEED, COUNT));
codes = [...new Set(codes)];
if (!codes.length) { console.error('Aucun code : utilise --codes, --codes-file ou --seed --count'); process.exit(1); }
const doc = { etape: 88, date: TODAY, seed: SEED || null, seuil: SEUIL, debut: new Date().toISOString(), total: codes.length, traites: [], echecs: [] };
let next = 0;
async function worker() {
  while (next < codes.length) {
    const code = codes[next++];
    const t0 = Date.now();
    try {
      const info = await infosCommune(code);
      const res = await construire(info);
      doc.traites.push({ ...res, ms: Date.now() - t0, heure: new Date().toISOString() });
      console.log(JSON.stringify({ ok: true, code, dept: info.dept, cand: res.candidats, verdicts: res.verdicts, bytes: res.bytes, ms: Date.now() - t0 }));
    } catch (e) {
      doc.echecs.push({ code, raison: String(e.message || e).slice(0, 200), ms: Date.now() - t0, heure: new Date().toISOString() });
      console.error(JSON.stringify({ ok: false, code, raison: String(e.message || e).slice(0, 200) }));
    }
    fs.mkdirSync(JOURNAL.replace(/\/[^/]+$/, ''), { recursive: true });
    fs.writeFileSync(JOURNAL, JSON.stringify(doc, null, 1));
    if (PAUSE_MS) await pause(PAUSE_MS);
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, codes.length) }, () => worker()));
doc.fin = new Date().toISOString();
fs.writeFileSync(JOURNAL, JSON.stringify(doc, null, 1));
console.log(JSON.stringify({ fin: doc.fin, total: doc.total, traites: doc.traites.length, echecs: doc.echecs.length, verdictsOk: doc.traites.filter((x) => x.verdicts).length }));

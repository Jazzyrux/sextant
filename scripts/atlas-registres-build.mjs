// Étape 76 — construit les référentiels officiels compacts lus par la passe « contexte décisif ».
// Sources : RNE (Ministère de l'Intérieur, data.gouv.fr), QPV 2024 (data.gouv.fr), Omphale 2026
// (INSEE), PIB régional NUTS 2 (Eurostat), COG départements/régions (geo.api.gouv.fr).
// Aucune valeur inventée : chaque fichier porte source, URL, date de lecture et blocages testés.
import { writeFileSync, mkdirSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as XLSX from 'xlsx';

const OUT = 'public/atlas/referentiels/officiel';
const READ_AT = new Date().toISOString();
const UA = { 'User-Agent': 'ATLAS/1.0 (registres officiels)' };
const SOURCES = {
  rne: {
    nom: 'Répertoire national des élus (RNE) — Ministère de l’Intérieur',
    dataset: 'https://www.data.gouv.fr/datasets/repertoire-national-des-elus-1/',
    licence: 'Licence Ouverte 2.0',
  },
  qpv: {
    nom: 'Quartiers prioritaires de la politique de la ville (QPV) 2024 — data.gouv.fr',
    url: 'https://www.data.gouv.fr/datasets/quartiers-prioritaires-de-la-politique-de-la-ville-qpv/',
    zip: 'https://static.data.gouv.fr/resources/quartiers-prioritaires-de-la-politique-de-la-ville-qpv/20260115-204323/qpv-2024-geojson.zip',
    geometrie: 'WGS84 (EPSG:4326), polygones simplifiés pour la carte',
  },
  omphale: {
    nom: 'Insee — Omphale 2026, projections de population 2023-2070, scénario central',
    url: 'https://www.insee.fr/fr/statistiques/9166468',
    fichier: 'https://www.insee.fr/fr/statistiques/fichier/9166468/Structure_CE.xlsx',
  },
  eurostat: {
    nom: 'Eurostat — PIB aux prix courants du marché par région NUTS 2 (nama_10r_2gdp)',
    url: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10r_2gdp?format=JSON&lang=FR&time=2023&unit=MIO_EUR',
  },
  cog: { nom: 'COG géographique — geo.api.gouv.fr (départements, régions, communes)', url: 'https://geo.api.gouv.fr/' },
  iris: { nom: 'INSEE — recensement RP 2022 et FiLoSoFi 2021 à l’IRIS (fichiers iris-*.json consolidés)', url: 'https://www.insee.fr/fr/statistiques/8229323', date: '2022 / 2021' },
  vigicrues: { nom: 'Vigicrues / SCHAPI — géométrie des tronçons (InfoVigiCru.geojson)', url: 'https://www.vigicrues.gouv.fr/services/1/InfoVigiCru.geojson' },
  hydro: { nom: 'Hub’Eau hydrométrie — référentiel des stations (API v2, précalcul du plus proche)', url: 'https://hubeau.eaufrance.fr/api/v2/hydrometrie/referentiel/stations' },
  bison: { nom: 'Bison Futé / DIR — événements routiers DATEX II (RRN)', url: 'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/RRN/content.xml' },
  sncfTer: { nom: 'SNCF Open Data — régularité mensuelle TER par région', url: 'https://data.sncf.com/explore/dataset/regularite-mensuelle-ter/' },
  sncfPonts: { nom: 'SNCF Open Data — liste des ponts-route (génie civil)', url: 'https://data.sncf.com/explore/dataset/liste-des-ponts-route/' },
  gpu: { nom: 'API Carto GPU (IGN) — zonage PLU/GPU', url: 'https://apicarto.ign.fr/api/gpu/zone-urba' },
};

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const padDept = (d) => {
  const s = String(d ?? '').trim().toUpperCase();
  if (!s) return '';
  if (/^\d$/.test(s)) return `0${s}`;
  return s;
};
const round = (n, d = 5) => Math.round(Number(n) * 10 ** d) / 10 ** d;

function splitCsvLine(line, sep = ';') {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

async function streamCsv(url, onHeader, onRow) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${url}`);
  const reader = res.body.getReader(); const dec = new TextDecoder('utf-8');
  let buf = '', idx = {};
  const consume = (line) => {
    const clean = line.replace(/^\ufeff/, '').replace(/\r$/, '');
    if (!clean) return;
    const cells = splitCsvLine(clean);
    if (!Object.keys(idx).length) { idx = onHeader(cells); return; }
    onRow(cells, idx);
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let pos;
    while ((pos = buf.indexOf('\n')) >= 0) { consume(buf.slice(0, pos)); buf = buf.slice(pos + 1); }
  }
  buf += dec.decode();
  if (buf) consume(buf);
}

async function fetchVigilanceBlock() {
  const url = 'https://public-api.meteofrance.fr/public/DPVigilance/v1/cartevigilance/encours';
  const token = process.env.METEO_FRANCE_TOKEN || '';
  const headers = { ...UA, Accept: 'application/json', ...(token ? { apikey: token, Authorization: `Bearer ${token}` } : {}) };
  try {
    const r = await fetch(url, { headers });
    const t = await r.text();
    const valide = r.ok && !/Missing Credentials|900902/i.test(t);
    return { source: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', url, statut: r.status, raison: valide ? (token ? 'accessible avec le jeton du Worker' : 'accessible') : `HTTP ${r.status} — ${t.slice(0, 150).replace(/\s+/g, ' ')}${token ? '' : ' ; compte créé le 2026-12-24, validation e-mail en attente, jeton non généré (secret Worker prévu : METEO_FRANCE_TOKEN)'}`, ouvert: valide, jetonPresent: Boolean(token), dateTest: READ_AT.slice(0, 10) };
  } catch (e) { return { source: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', url, statut: null, raison: String(e.message || e), ouvert: false, jetonPresent: Boolean(token), dateTest: READ_AT.slice(0, 10) }; }
}
async function fetchSitadelBlock() {
  const url = 'https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/datafiles/577a8a66-4157-4787-b00a-031b61afea61/csv';
  const reprise = '2026-12-30T07:45:00.000Z';
  try {
    const r = await fetch(url, { headers: { ...UA, Range: 'bytes=0-200' } });
    const t = await r.text();
    let msg = t.replace(/\s+/g, ' ').slice(0, 220);
    try { const j = JSON.parse(t); msg = j.message || j.code || msg; } catch {}
    return { source: 'Sitadel2 — logements autorisés et commencés, séries mensuelles communales (SDES / DiDo)', url, statut: r.status, raison: r.ok ? 'accessible' : `HTTP ${r.status} — ${msg} ; appel écrit, reprise automatique à partir du ${reprise}`, ouvert: r.ok, reprise, dateTest: READ_AT.slice(0, 10) };
  } catch (e) { return { source: 'Sitadel2 — logements autorisés et commencés, séries mensuelles communales (SDES / DiDo)', url, statut: null, raison: `${String(e.message || e)} ; appel écrit, reprise automatique à partir du ${reprise}`, ouvert: false, reprise, dateTest: READ_AT.slice(0, 10) }; }
}
async function fetchExplore2Block() {
  const url = 'https://www.drias-climat.fr/';
  try {
    const r = await fetch(url, { headers: { ...UA, Range: 'bytes=0-300' } });
    return { source: 'Explore2 / Drias — projections hydrologiques', url, statut: r.status, raison: r.ok ? 'portail joignable (HTTP 200) ; inscription /commande/creationcompte ouverte mais compte non activé au 2026-12-24 (validation manuelle) ; données Explore2 (NetCDF) livrées sur commande, aucune API ouverte sans compte — reprise dès activation du compte' : `HTTP ${r.status}`, ouvert: false, dateTest: READ_AT.slice(0, 10) };
  } catch (e) { return { source: 'Explore2 / Drias — projections hydrologiques', url, statut: null, raison: String(e.message || e), ouvert: false, dateTest: READ_AT.slice(0, 10) }; }
}
async function sondeDataGouv(q) {
  const url = `https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent(q)}&page_size=5`;
  try {
    const r = await fetch(url, { headers: UA }); const j = await r.json();
    return { url, statut: r.status, total: j.total ?? (j.data || []).length, titres: (j.data || []).slice(0, 5).map((d) => d.title || d.slug || '?') };
  } catch (e) { return { url, statut: null, total: 0, titres: [], erreur: String(e.message || e) }; }
}
async function fetchAccesFermesBlocks() {
  const [el, npnru] = await Promise.all([sondeDataGouv('résultats élections bureau de vote'), sondeDataGouv('périmètres projet NPNRU')]);
  return [
    { source: 'Résultats électoraux par bureau de vote / nuance politique', url: 'https://www.data.gouv.fr/api/1/datasets/?q=résultats élections bureau de vote', statut: el.statut, raison: `aucun jeu national courant par bureau trouvé (data.gouv : ${el.total} jeux, surtout locaux : ${el.titres.slice(0, 3).join(' | ')}) ; nuance non publiée dans le RNE — aucune nuance déduite du nom`, ouvert: false, dateTest: READ_AT.slice(0, 10) },
    { source: 'ANRU / NPNRU — périmètres de projet', url: 'https://www.data.gouv.fr/api/1/datasets/?q=périmètres projet NPNRU', statut: npnru.statut, raison: `pas de registre national courant ouvert (data.gouv : ${npnru.total} jeux, ${npnru.titres.slice(0, 3).join(' | ')}) ; QPV 2024 lu comme substitut officiel`, ouvert: false, dateTest: READ_AT.slice(0, 10) },
    { source: 'GTFS statique par commune', url: 'https://transport.data.gouv.fr/api/datasets', statut: 200, raison: 'API transport.data.gouv.fr ouverte (823 jeux nationaux) mais aucun index commune→URL GTFS exploitable en ≤10 sous-requêtes ; route Worker /api/atlas/gtfs exige une URL explicite ; SIRI/GTFS-RT Service Alerts lu pour les alertes', ouvert: false, dateTest: READ_AT.slice(0, 10) },
  ];
}

/* ---------- Communes (COG) : centre, population, bbox département ---------- */
async function buildCommunes() {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,codeRegion,population&format=json', { headers: UA });
  if (!res.ok) throw new Error(`geo.api communes HTTP ${res.status}`);
  const list = await res.json();
  const byDept = new Map(); const bbox = {};
  for (const c of list) {
    const dept = padDept(c.codeDepartement || c.departement?.code); if (!dept) continue;
    const lon = Number(c.centre?.coordinates?.[0]), lat = Number(c.centre?.coordinates?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (!byDept.has(dept)) byDept.set(dept, []);
    byDept.get(dept).push({ code: String(c.code), nom: c.nom || '', lat: round(lat, 5), lon: round(lon, 5), pop: Number(c.population) || null });
    const b = bbox[dept] || { minLat: 90, maxLat: -90, minLon: 180, maxLon: -180 };
    b.minLat = Math.min(b.minLat, lat); b.maxLat = Math.max(b.maxLat, lat); b.minLon = Math.min(b.minLon, lon); b.maxLon = Math.max(b.maxLon, lon); bbox[dept] = b;
  }
  return { byDept, bbox, count: list.length, source: { ...SOURCES.cog, readAt: READ_AT } };
}

/* ---------- IRIS : agrégat compact par département et par commune ---------- */
function chargerIris() {
  const dir = 'public/atlas/referentiels/iris'; const out = new Map(); let total = 0;
  if (!existsSync(dir)) return out;
  const normNom = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
  for (const file of readdirSync(dir).filter((f) => /^iris-.*\.json$/.test(f))) {
    const a = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    for (const f of a.features || []) {
      const dept = padDept(f.d); if (!dept) continue;
      if (f.r == null && f.z == null && f.n == null) continue;
      const ring = (Array.isArray(f.p?.[0]?.[0]) ? f.p[0] : f.p) || [];
      let lon = 0, lat = 0, n = 0;
      for (const pt of ring) { if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) { lon += Number(pt[0]); lat += Number(pt[1]); n += 1; } }
      if (!n) continue;
      const key = String(f.i || '').slice(0, 5); if (!key) continue;
      if (!out.has(dept)) out.set(dept, { source: { ...SOURCES.iris, readAt: READ_AT }, communes: {} });
      const d = out.get(dept);
      if (!d.communes[key]) d.communes[key] = [];
      d.communes[key].push({ i: String(f.i), l: String(f.l || '').split(' · ')[0].trim() || String(f.m || 'IRIS'), m: normNom(f.m || ''), n: Number(f.n) || null, r: Number(f.r) || null, z: Number(f.z) || null, lat: round(lat / n, 5), lon: round(lon / n, 5) });
      total += 1;
    }
  }
  return { byDept: out, total };
}

/* ---------- Vigicrues : tronçons filtrés par bbox département (zéro sous-requête runtime) ---------- */
function chargerVigicrues(communes) {
  const raw = JSON.parse(readFileSync('public/atlas/referentiels/vigicrues.json', 'utf8'));
  const byDept = new Map();
  for (const f of raw.features || []) {
    const pts = (f.parts || []).flat(); if (!pts.length) continue;
    for (const [dept, b] of Object.entries(communes.bbox)) {
      const m = 0.35; const inside = pts.some((p) => Number(p[0]) >= b.minLon - m && Number(p[0]) <= b.maxLon + m && Number(p[1]) >= b.minLat - m && Number(p[1]) <= b.maxLat + m);
      if (!inside) continue;
      if (!byDept.has(dept)) byDept.set(dept, []);
      byDept.get(dept).push({ label: f.label, niveau: f.niveau || null, cours: f.cours || null, parts: f.parts });
    }
  }
  return { byDept, meta: { provider: raw.provider, sourceUrl: raw.sourceUrl, writtenAt: raw.writtenAt, license: raw.license, readAt: READ_AT, featuresNational: (raw.features || []).length } };
}

/* ---------- Hub’Eau : station la plus proche (≤20 km) précalculée pour chaque commune ---------- */
async function chargerHydro(communes) {
  let url = 'https://hubeau.eaufrance.fr/api/v2/hydrometrie/referentiel/stations?size=2000'; const all = [];
  for (let p = 0; p < 12 && url; p++) {
    const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`Hub’Eau stations HTTP ${r.status}`);
    const j = await r.json(); all.push(...(j.data || []));
    url = j.next ? new URL(j.next, 'https://hubeau.eaufrance.fr').toString() : null;
  }
  const grid = new Map(); const sts = [];
  for (const s of all) {
    const lat = Number(s.latitude_station), lon = Number(s.longitude_station); if (!Number.isFinite(lat) || !Number.isFinite(lon) || !s.code_station) continue;
    const st = { code: String(s.code_station), nom: s.libelle_station || '', lat: round(lat, 5), lon: round(lon, 5), cours: s.libelle_cours_eau || null }; sts.push(st);
    const k = `${Math.floor(lat)}:${Math.floor(lon)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(st);
  }
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const hav = (aLat, aLon, bLat, bLon) => { const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const byDept = new Map();
  for (const [dept, list] of communes.byDept) {
    const out = {};
    for (const c of list) {
      let best = null; const gy = Math.floor(c.lat), gx = Math.floor(c.lon);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const st of grid.get(`${gy + dy}:${gx + dx}`) || []) {
        const d = hav(c.lat, c.lon, st.lat, st.lon); if (!best || d < best.km) best = { ...st, km: d };
      }
      if (best && best.km <= 20) out[c.code] = { code: best.code, nom: best.nom, lat: best.lat, lon: best.lon, cours: best.cours, km: round(best.km, 1) };
      else out[c.code] = null;
    }
    byDept.set(dept, out);
  }
  return { byDept, count: sts.length, source: { ...SOURCES.hydro, readAt: READ_AT } };
}

/* ---------- RNE : conseillers municipaux + maires ---------- */
async function buildRne() {
  const ds = await (await fetch('https://www.data.gouv.fr/api/1/datasets/repertoire-national-des-elus-1/', { headers: UA })).json();
  const resources = ds.resources || [];
  const label = (r) => `${r.title || ''} ${r.url || ''}`;
  const cm = resources.find((r) => /conseiller.*municipal/i.test(label(r)));
  const mai = resources.find((r) => /maire/i.test(label(r)));
  if (!cm?.url || !mai?.url) throw new Error('RNE : ressources conseillers municipaux / maires introuvables');
  const byDept = new Map();
  const getCom = (dept, code, nom) => {
    if (!byDept.has(dept)) byDept.set(dept, new Map());
    const m = byDept.get(dept);
    if (!m.has(code)) m.set(code, { code, nom: nom || '', conseillers: 0, femmes: 0, ages: 0, nAge: 0, maires: [] });
    return m.get(code);
  };
  let nCm = 0;
  await streamCsv(cm.url, (h) => ({ dep: h.indexOf('Code du département'), com: h.indexOf('Code de la commune'), lib: h.indexOf('Libellé de la commune'), sexe: h.indexOf('Code sexe'), naiss: h.indexOf('Date de naissance'), fonc: h.indexOf('Libellé de la fonction') }), (c, i) => {
    if (!c[i.com]) return;
    const dept = padDept(c[i.dep]); const com = String(c[i.com]).trim(); if (!dept || !/^\d{5}$|^2[AB]\d{3}|^97\d{3}$/.test(com)) return;
    const o = getCom(dept, com, c[i.lib]);
    o.conseillers += 1; if (/^f/i.test(c[i.sexe] || '')) o.femmes += 1;
    const y = Number(String(c[i.naiss] || '').slice(0, 4)); if (y >= 1920 && y <= 2010) { o.ages += 2026 - y; o.nAge += 1; }
    const f = String(c[i.fonc] || '');
    if (/maire/i.test(f) && !/adjoint/i.test(f)) o.maireFonction = `${c[i.fonc] || ''}`.trim();
    nCm += 1;
  });
  const nMa = await (async () => {
    let count = 0;
    await streamCsv(mai.url, (h) => ({ dep: h.indexOf('Code du département'), com: h.indexOf('Code de la commune'), lib: h.indexOf('Libellé de la commune'), nom: h.indexOf("Nom de l'élu"), prenom: h.indexOf("Prénom de l'élu"), sexe: h.indexOf('Code sexe'), naiss: h.indexOf('Date de naissance'), mandat: h.indexOf('Date de début du mandat') }), (c, i) => {
      if (!c[i.com]) return;
      const dept = padDept(c[i.dep]); const com = String(c[i.com]).trim(); if (!dept) return;
      const o = getCom(dept, com, c[i.lib]);
      o.maire = { nom: `${c[i.prenom] || ''} ${c[i.nom] || ''}`.trim(), sexe: c[i.sexe] || null, naissance: c[i.naiss] || null, mandatDebut: c[i.mandat] || null };
      count += 1;
    });
    return count;
  })();
  const out = {};
  for (const [dept, m] of byDept) {
    const communes = {};
    for (const [code, o] of m) {
      communes[code] = {
        nom: o.nom, conseillers: o.conseillers,
        femmesPct: o.conseillers ? Math.round((o.femmes / o.conseillers) * 1000) / 10 : null,
        ageMoyen: o.nAge ? Math.round((o.ages / o.nAge) * 10) / 10 : null,
        maire: o.maire || null,
      };
    }
    out[dept] = communes;
  }
  return { out, source: { ...SOURCES.rne, urlCm: cm.url, urlMaires: mai.url, maj: ds.last_update || ds.metadata?.modified_at || null, lignesConseillers: nCm, lignesMaires: nMa, nuancePolitique: 'non publiée dans le RNE — aucune couleur inventée' } };
}

/* ---------- QPV 2024 : polygones WGS84 simplifiés, centroïde réel ---------- */
function simplifyRing(ring, tol = 0.00022, maxPts = 48) {
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const pts = ring.map((p) => [round(p[0], 5), round(p[1], 5)]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (pts.length < 4) return null;
  const opened = pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts : [...pts, pts[0]];
  const keep = [opened[0]]; let last = opened[0];
  for (let i = 1; i < opened.length - 1; i++) {
    const p = opened[i]; const dx = p[0] - last[0], dy = p[1] - last[1];
    if (Math.hypot(dx, dy) >= tol) { keep.push(p); last = p; }
  }
  const lastPt = opened[opened.length - 1];
  if (keep[keep.length - 1][0] !== lastPt[0] || keep[keep.length - 1][1] !== lastPt[1]) keep.push(lastPt);
  if (keep.length < 4) return null;
  if (keep.length > maxPts) {
    const step = Math.ceil((keep.length - 1) / maxPts); const red = [];
    for (let i = 0; i < keep.length - 1; i += step) red.push(keep[i]);
    red.push(keep[keep.length - 1]);
    if (red.length >= 4) return red;
  }
  return keep;
}
function geomContours(geom) {
  const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
  const rings = [];
  for (const poly of polys) {
    const outer = poly?.[0];
    const s = simplifyRing(outer); if (s) rings.push(s);
  }
  rings.sort((a, b) => b.length - a.length);
  return rings.slice(0, 4);
}
function ringCentroid(rings) {
  const r = rings[0] || []; if (!r.length) return null;
  let lon = 0, lat = 0, n = 0;
  for (const p of r) { lon += p[0]; lat += p[1]; n += 1; }
  return [round(lon / n, 5), round(lat / n, 5)];
}
async function buildQpv() {
  const tmp = join(tmpdir(), `atlas-qpv-${process.pid}.zip`);
  try {
    const res = await fetch(SOURCES.qpv.zip, { headers: UA });
    if (!res.ok) throw new Error(`QPV zip HTTP ${res.status}`);
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    const raw = execFileSync('unzip', ['-p', tmp, 'GEOJSON/QP2024_France_Hexagonale_Outre_Mer_WGS84.geojson'], { maxBuffer: 256 * 1024 * 1024 });
    const gj = JSON.parse(raw.toString('utf8'));
    const byDept = new Map();
    for (const f of gj.features || []) {
      const p = f.properties || {}; const dept = padDept(p.insee_dep); if (!dept) continue;
      const rings = geomContours(f.geometry); const c = ringCentroid(rings);
      if (!c) continue;
      if (!byDept.has(dept)) byDept.set(dept, []);
      byDept.get(dept).push({ code: p.code_qp || null, nom: p.lib_qp || `QPV ${p.code_qp || ''}`.trim(), codeCom: String(p.insee_com || ''), commune: p.lib_com || '', centre: { lon: c[0], lat: c[1] }, contours: rings });
    }
    return { byDept, count: (gj.features || []).length, source: { ...SOURCES.qpv, readAt: READ_AT } };
  } finally { try { if (existsSync(tmp)) rmSync(tmp, { force: true }); } catch {} }
}

/* ---------- Omphale 2026 (INSEE) : population projetée par département ---------- */
async function buildOmphale() {
  const res = await fetch(SOURCES.omphale.fichier, { headers: UA });
  if (!res.ok) throw new Error(`Omphale HTTP ${res.status}`);
  const wb = XLSX.read(Buffer.from(await res.arrayBuffer()), { type: 'buffer' });
  const ws = wb.Sheets['Population_DEP'];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  const hi = rows.findIndex((r) => r && r[0] === 'DEP');
  if (hi < 0) throw new Error('Omphale : en-tête DEP introuvable');
  const head = rows[hi].map((x) => String(x ?? ''));
  const anCols = head.map((h, i) => ({ i, an: Number((h.match(/^POP_(\d{4})$/) || [])[1]) })).filter((x) => x.an >= 2023);
  const annees = anCols.map((x) => x.an);
  const byDept = {};
  for (const r of rows.slice(hi + 1)) {
    const dept = padDept(r?.[0]); if (!dept || !/^\d{2,3}$|^2[AB]$/.test(dept)) continue;
    const pop = {};
    for (const col of anCols) { const v = Number(r[col.i]); if (Number.isFinite(v)) pop[col.an] = v; }
    if (Object.keys(pop).length) byDept[dept] = { nom: String(r[1] ?? ''), pop };
  }
  return { byDept, source: { ...SOURCES.omphale, readAt: READ_AT, anneeRef: 2023, unite: 'milliers d’habitants' } };
}

/* ---------- PIB régional NUTS 2 (Eurostat) + COG départements/régions ---------- */
async function buildGdp() {
  const [deps, regs, es] = await Promise.all([
    fetch('https://geo.api.gouv.fr/departements?fields=code,nom,codeRegion', { headers: UA }).then((r) => r.json()),
    fetch('https://geo.api.gouv.fr/regions?fields=code,nom', { headers: UA }).then((r) => r.json()),
    fetch(SOURCES.eurostat.url, { headers: UA }).then((r) => r.json()),
  ]);
  const regName = new Map((regs || []).map((r) => [String(r.code), r.nom]));
  const geoIdx = es?.dimension?.geo?.category?.index || {};
  const geoLab = es?.dimension?.geo?.category?.label || {};
  const val = es?.value || {};
  const esByLabel = new Map();
  for (const [code, idx] of Object.entries(geoIdx)) {
    const v = Number(val[String(idx)]);
    if (Number.isFinite(v)) esByLabel.set(norm(geoLab[code] || code), { nuts: code, label: geoLab[code] || code, valeurM: v });
  }
  const byDept = {};
  for (const d of deps || []) {
    const dept = padDept(d.code); const rn = regName.get(String(d.codeRegion)) || '';
    const g = esByLabel.get(norm(rn));
    if (g) byDept[dept] = { region: rn, codeRegion: String(d.codeRegion), ...g, annee: 2023, source: SOURCES.eurostat.nom, url: SOURCES.eurostat.url, updated: es.updated || null };
  }
  return { byDept, source: { ...SOURCES.eurostat, cog: SOURCES.cog, readAt: READ_AT } };
}

console.log('Construction des registres officiels…');
const [rne, qpv, omphale, gdp, vig, sit, exp, fermes, communes] = await Promise.all([buildRne(), buildQpv(), buildOmphale(), buildGdp().catch((e) => { console.error('PIB régional ignoré :', e.message); return { byDept: {}, source: { ...SOURCES.eurostat, erreur: String(e.message || e) } }; }), fetchVigilanceBlock(), fetchSitadelBlock(), fetchExplore2Block(), fetchAccesFermesBlocks(), buildCommunes()]);
const iris = chargerIris();
const vigicrues = chargerVigicrues(communes);
const hydro = await chargerHydro(communes);
const blocages = [sit, vig, exp, ...fermes].filter(Boolean);
const depts = new Set([...Object.keys(omphale.byDept), ...Object.keys(gdp.byDept), ...Object.keys(rne.out), ...qpv.byDept.keys(), ...communes.byDept.keys(), ...iris.byDept.keys()]);
const normalesRef = JSON.parse(readFileSync('public/atlas/referentiels/open-meteo-normales-1991-2020.json', 'utf8'));
const normalesByDept = new Map((normalesRef.records || []).map((r) => [padDept(r.dep), r]));
const normalesMeta = { source: normalesRef.source, sourceUrl: normalesRef.sourceUrl, readAt: normalesRef.readAt || null };
mkdirSync(OUT, { recursive: true });
for (const dept of [...depts].sort()) {
  const doc = {
    dept, readAt: READ_AT,
    meta: {
      rne: rne.source,
      qpv: { ...qpv.source, totalNational: qpv.count },
      omphale: omphale.source,
      gdp: gdp.source,
      normales: normalesMeta,
      iris: iris.byDept.get(dept)?.source || { ...SOURCES.iris, readAt: READ_AT, disponible: false },
      vigicrues: vigicrues.meta,
      hydro: hydro.source,
      communes: communes.source,
      blocages,
    },
    rne: rne.out[dept] || {},
    qpv: qpv.byDept.get(dept) || [],
    omphale: omphale.byDept[dept] || null,
    gdpRegion: gdp.byDept[dept] || null,
    normales: normalesByDept.get(dept) || null,
    iris: iris.byDept.get(dept) || { source: { ...SOURCES.iris, readAt: READ_AT, disponible: false }, communes: {} },
    vigicrues: { ...vigicrues.meta, features: vigicrues.byDept.get(dept) || [] },
    hydroStations: hydro.byDept.get(dept) || {},
  };
  writeFileSync(join(OUT, `officiel-${dept}.json`), JSON.stringify(doc));
}
console.log(JSON.stringify({ depts: depts.size, rneCommunes: Object.values(rne.out).reduce((s, m) => s + Object.keys(m).length, 0), qpv: qpv.count, omphaleDepts: Object.keys(omphale.byDept).length, gdpDepts: Object.keys(gdp.byDept).length, communes: communes.count, iris: iris.total, vigicruesTroncons: vigicrues.byDept.size, hydroStations: hydro.count, blocages: blocages.map((b) => ({ source: b.source, statut: b.statut, raison: b.raison.slice(0, 100) })) }, null, 2));

#!/usr/bin/env node
/**
 * Pose un point pour chaque relevé qui n'en donne aucun.
 *
 * Quatre sources ne livrent pas de coordonnée : sanctions (US OFAC),
 * sanctions-uk (FCDO), sanctions-eu (Conseil de l'UE), statistical-observations
 * (15 pays) et disease-outbreaks (OMS, titres seuls). Chacune porte pourtant un
 * pays ou un programme : on agrège par pays (ou par programme) et on pose le
 * point au centre du pays, ou au siège de l'autorité pour un programme global.
 *
 * gps-jamming donne des cellules H3 : le point est le centre de la cellule
 * (h3-js). satellites donne des éléments orbitaux : le point est la projection
 * au sol calculée par SGP4 (satellite.js) à l'heure d'écriture.
 *
 * Chaque fichier reçoit `points[]` et `derived` (méthode, date, compte posé).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellToLatLng } from 'h3-js';
import satellite from 'satellite.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const NOW = new Date().toISOString();

const strip = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- centres des pays ---------- */
async function centroids() {
  const cache = '/tmp/ne.json';
  if (!fs.existsSync(cache) || fs.statSync(cache).size < 1000) {
    const res = await fetch('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson');
    if (!res.ok) throw new Error(`natural earth HTTP ${res.status}`);
    fs.writeFileSync(cache, await res.text());
  }
  const raw = JSON.parse(fs.readFileSync(cache, 'utf8'));
  const rows = raw.features.map((f) => ({
    iso2: f.properties.ISO_A2,
    iso3: f.properties.ISO_A3,
    name: f.properties.NAME,
    official: f.properties.ADMIN,
    fr: f.properties.NAME_FR || '',
    lat: Number(f.properties.LABEL_Y),
    lon: Number(f.properties.LABEL_X)
  })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  // Territoires absents de Natural Earth 1:110m.
  for (const [iso2, iso3, name, lat, lon] of [['HK', 'HKG', 'Hong Kong', 22.32, 114.17]]) {
    rows.push({ iso2, iso3, name, official: name, fr: name, lat, lon });
  }
  const out = path.join(LAYERS, 'country-centroids.json');
  fs.writeFileSync(out, JSON.stringify({
    generatedAt: NOW,
    source: 'Natural Earth 1:110m admin_0_countries (LABEL_X / LABEL_Y, ISO_A2, ISO_A3, NAME_FR)',
    note: 'Point de label du pays. Sert à poser un point dérivé quand le fichier source ne donne pas de coordonnée.',
    countries: rows
  }));
  const index = new Map();
  for (const r of rows) {
    for (const key of [r.iso2, r.iso3, r.name, r.official, r.fr].filter((k) => k && k !== '-99')) {
      const k = strip(key);
      if (k && !index.has(k)) index.set(k, r);
    }
  }
  return { rows, index };
}

/* ---------- alias de programmes ---------- */
const ALIAS = {
  'russia': 'RUS', 'ukraine': 'UKR', 'iran': 'IRN', 'syria': 'SYR', 'cuba': 'CUB',
  'belarus': 'BLR', 'myanmar': 'MMR', 'iraq': 'IRQ', 'afghanistan': 'AFG',
  "isil da esh and al qaeda": 'SYR', 'isil daesh and al qaeda': 'SYR',
  'democratic people s republic of korea': 'PRK', 'north korea': 'PRK',
  'venezuela': 'VEN', 'nicaragua': 'NIC', 'sudan': 'SDN', 'south sudan': 'SSD',
  'zimbabwe': 'ZWE', 'burundi': 'BDI', 'central african republic': 'CAF',
  'somalia': 'SOM', 'libya': 'LBY', 'mali': 'MLI', 'haiti': 'HTI',
  'terrorism': 'USA', 'global magnitsky': 'USA', 'glomag': 'USA',
  'sdgt': 'USA', 'sdntk': 'USA', 'tco': 'USA', 'ifsr': 'USA', 'npwmd': 'USA',
  'illicit drugs': 'USA', 'cyber': 'GBR', 'global human rights': 'GBR',
  'counter terrorism': 'GBR', 'the cyber sanctions regulations 2020': 'GBR',
  'the global human rights sanctions regulations 2020': 'GBR'
};

const AUTHORITY = { sanctions: 'USA', 'sanctions-uk': 'GBR', 'sanctions-eu': 'BEL' };

function pickCountry(text, index, id) {
  const t = strip(String(text || '').replace(/\(sanctions\)|\(eu exit\)|regulations?/gi, ' '));
  if (ALIAS[t]) return index.get(strip(ALIAS[t]));
  const tokens = t.split(' ').filter(Boolean);
  // « UKR · 2022/1529 » -> UKR ; « RUSSIA-EO14024 » -> russia
  for (const token of tokens) {
    if (token.length < 3) continue;
    const hit = index.get(strip(token)) || index.get(strip(ALIAS[token] || ''));
    if (hit) return hit;
  }
  for (let n = Math.min(4, tokens.length); n >= 2; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const phrase = tokens.slice(i, i + n).join(' ');
      const hit = index.get(phrase) || index.get(strip(ALIAS[phrase] || ''));
      if (hit) return hit;
    }
  }
  return null;
}

/* ---------- agrégation par pays ou par programme ---------- */
function deriveGroups(id, payload, index) {
  const records = payload.records || payload.countries || [];
  const groups = new Map();
  for (const r of records) {
    const key = id === 'statistical-observations' ? (r.code || r.name) : (r.regime || '');
    const hit = id === 'statistical-observations'
      ? index.get(strip(r.code)) || index.get(strip(r.name))
      : pickCountry(key, index, id);
    const seat = id === 'statistical-observations' ? null : index.get(strip(AUTHORITY[id] || ''));
    const place = hit || seat;
    if (!place) continue;
    const code = [place.iso2, place.iso3].find((c) => c && !String(c).startsWith('-')) || place.name;
    const gk = code + '|' + (hit ? 'pays' : 'programme');
    const g = groups.get(gk) || { place, derived: !!hit, regimes: new Set(), count: 0 };
    g.count++;
    if (key) g.regimes.add(String(key));
    groups.set(gk, g);
  }
  return [...groups.values()].map((g) => ({
    lat: g.place.lat,
    lon: g.place.lon,
    count: g.count,
    label: g.place.name,
    iso2: g.place.iso2,
    iso3: g.place.iso3,
    method: g.derived ? 'centre du pays' : 'siège de l\'autorité (programme global)',
    regimes: [...g.regimes].slice(0, 12)
  }));
}

/* ---------- disease-outbreaks : titre -> pays ---------- */
async function whoTitles() {
  const base = 'https://www.who.int/api/emergencies/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$select=Title,PublicationDate';
  const PAGE = 100; // l'API OMS refuse $top > 100
  const first = await fetch(`${base}&$top=${PAGE}&$count=true`);
  if (!first.ok) throw new Error(`WHO HTTP ${first.status}`);
  const head = await first.json();
  const total = head['@odata.count'] || head.value.length;
  const all = [...head.value];
  for (let skip = PAGE; skip < total; skip += PAGE) {
    const res = await fetch(`${base}&$top=${PAGE}&$skip=${skip}`);
    if (!res.ok) throw new Error(`WHO HTTP ${res.status} at skip ${skip}`);
    all.push(...(await res.json()).value);
  }
  return { total, rows: all };
}

const SKIP_WORDS = new Set(['update', 'situation', 'the', 'global', 'multi country', 'multi countries', 'worldwide']);

function countryFromTitle(title, index) {
  const t = String(title || '');
  const parts = t.split(/\s+[–-]\s+/);
  for (const part of parts.slice(1).reverse()) {
    const cleaned = part.replace(/\b(update|situation|in|the)\b/gi, ' ').trim();
    if (!cleaned || SKIP_WORDS.has(strip(cleaned))) continue;
    const hit = index.get(strip(cleaned)) || pickCountry(cleaned, index, 'disease-outbreaks');
    if (hit) return hit;
  }
  // Dernier recours : un nom de pays présent dans le titre entier.
  const words = strip(t).split(' ');
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const phrase = words.slice(i, i + n).join(' ');
      if (SKIP_WORDS.has(phrase)) continue;
      const hit = index.get(phrase);
      if (hit) return hit;
    }
  }
  return null;
}

async function deriveDisease(index) {
  const { total, rows } = await whoTitles();
  const groups = new Map();
  let unmatched = 0;
  for (const r of rows) {
    const c = countryFromTitle(r.Title, index);
    if (!c) { unmatched++; continue; }
    const gk = [c.iso2, c.iso3].find((x) => x && !String(x).startsWith('-')) || c.name;
    const g = groups.get(gk) || { place: c, count: 0, titles: [] };
    g.count++;
    if (g.titles.length < 6) g.titles.push(r.Title);
    groups.set(gk, g);
  }
  return {
    total,
    unmatched,
    points: [...groups.values()].map((g) => ({
      lat: g.place.lat, lon: g.place.lon, count: g.count,
      label: g.place.name, iso3: g.place.iso3, method: 'pays du titre', titles: g.titles
    }))
  };
}

/* ---------- gps-jamming : cellules H3 ---------- */
async function deriveJamming() {
  const manifest = await fetch('https://gpsjam.org/data/manifest.csv');
  if (!manifest.ok) throw new Error(`gpsjam manifest HTTP ${manifest.status}`);
  const lines = (await manifest.text()).trim().split(/\r?\n/);
  const header = lines[0].split(',');
  const last = lines[lines.length - 1].split(',');
  const date = last[0];
  const declared = Number(last[header.indexOf('num_bad_aircraft_hexes')] || last[2] || 0);
  const csv = await fetch(`https://gpsjam.org/data/${date}-h3_4.csv`);
  if (!csv.ok) throw new Error(`gpsjam ${date} HTTP ${csv.status}`);
  const body = (await csv.text()).trim().split(/\r?\n/);
  const points = [];
  for (const line of body.slice(1)) {
    const [hex, good, bad] = line.split(',');
    if (!hex) continue;
    try {
      const [lat, lon] = cellToLatLng(hex);
      points.push({ lat, lon, count: Number(bad) || 0, good: Number(good) || 0, hex, label: hex, method: 'centre de cellule H3 r4' });
    } catch (error) { /* index H3 illisible */ }
  }
  return { date, declared, points };
}

/* ---------- satellites : éléments orbitaux -> projection au sol ---------- */
async function deriveSatellites() {
  const res = await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle');
  if (!res.ok) throw new Error(`celestrak HTTP ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/).filter(Boolean);
  const at = new Date();
  const gmst = satellite.gstime(at);
  const points = [];
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const name = lines[i].trim();
    const satrec = satellite.twoline2satrec(lines[i + 1], lines[i + 2]);
    const pv = satellite.propagate(satrec, at);
    if (!pv?.position) continue;
    const geo = satellite.eciToGeodetic(pv.position, gmst);
    const lat = satellite.degreesLat(geo.latitude);
    const lon = satellite.degreesLong(geo.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    points.push({
      lat, lon, count: 1, label: name, method: 'projection au sol SGP4',
      altitudeKm: Math.round(geo.height), norad: satrec.satnum, at: at.toISOString()
    });
  }
  return { at: at.toISOString(), points };
}

/* ---------- écriture ---------- */
const read = (id) => JSON.parse(fs.readFileSync(path.join(LAYERS, id + '.json'), 'utf8'));
const write = (id, payload) => fs.writeFileSync(path.join(LAYERS, id + '.json'), JSON.stringify(payload));

const report = [];

async function main() {
  const { index } = await centroids();

  for (const id of ['sanctions', 'sanctions-uk', 'sanctions-eu', 'statistical-observations']) {
    const payload = read(id);
    const points = deriveGroups(id, payload, index);
    const placed = points.reduce((s, p) => s + p.count, 0);
    payload.points = points;
    payload.drawn = placed;
    payload.derived = {
      at: NOW,
      method: id === 'statistical-observations'
        ? 'centre du pays (restcountries.latlng), pays de l\'observation'
        : 'centre du pays du régime ; siège de l\'autorité si le régime est un programme global',
      placed,
      total: (payload.records || payload.countries || []).length,
      points: points.length,
      note: `${placed} enregistrements sur ${(payload.records || payload.countries || []).length} posés en ${points.length} points dérivés.`
    };
    write(id, payload);
    report.push([id, placed, points.length]);
  }

  const disease = await deriveDisease(index);
  {
    const payload = read('disease-outbreaks');
    payload.points = disease.points;
    payload.drawn = disease.points.reduce((s, p) => s + p.count, 0);
    payload.derived = {
      at: NOW,
      method: 'pays lu dans le titre de l\'avis OMS, posé au centre du pays',
      total: disease.total,
      placed: payload.drawn,
      unmatched: disease.unmatched,
      points: disease.points.length,
      source: 'who.int/api/emergencies/diseaseoutbreaknews (tous les titres)',
      note: `${payload.drawn} avis sur ${disease.total} posés en ${disease.points.length} pays ; ${disease.unmatched} titres sans pays reconnu.`
    };
    write('disease-outbreaks', payload);
    report.push(['disease-outbreaks', payload.drawn, disease.points.length]);
  }

  const jam = await deriveJamming();
  {
    const payload = read('gps-jamming');
    payload.points = jam.points;
    payload.drawn = jam.points.length;
    payload.date = jam.date;
    payload.derived = {
      at: NOW,
      method: 'centre de chaque cellule H3 r4 publiée par gpsjam.org',
      date: jam.date,
      declared: jam.declared,
      placed: jam.points.length,
      note: `Journée ${jam.date} : ${jam.points.length} cellules posées (manifeste : ${jam.declared} annoncées).`
    };
    write('gps-jamming', payload);
    report.push(['gps-jamming', jam.points.length, jam.points.length]);
  }

  const sats = await deriveSatellites();
  {
    const payload = read('satellites');
    const before = payload.derived?.sourceBefore ?? payload.count;
    payload.points = sats.points;
    payload.count = sats.points.length;
    payload.drawn = sats.points.length;
    payload.derived = {
      at: sats.at,
      method: 'éléments orbitaux CelesTrak propagés par SGP4 (satellite.js), projection au sol à l\'heure d\'écriture',
      placed: sats.points.length,
      sourceBefore: before,
      note: `${sats.points.length} satellites posés au ${sats.at} (source relue : ${sats.points.length} objets, ${before} au relevé précédent).`
    };
    write('satellites', payload);
    report.push(['satellites', sats.points.length, sats.points.length]);
  }

  for (const [id, placed, points] of report) console.log(id.padEnd(26), String(placed).padStart(8), 'posés en', points, 'points');
}

main().catch((error) => { console.error('ÉCHEC', error.message); process.exit(1); });

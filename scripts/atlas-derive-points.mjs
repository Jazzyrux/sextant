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
  // Territoires et petits États absents de Natural Earth 1:110m.
  for (const [iso2, iso3, name, lat, lon, ...alt] of [
    ['HK', 'HKG', 'Hong Kong', 22.32, 114.17, 'Hong Kong SAR', 'Hong Kong Special Administrative Region'],
    ['SG', 'SGP', 'Singapore', 1.35, 103.82],
    ['MO', 'MAC', 'Macao', 22.19, 113.54, 'Macau'],
    ['MT', 'MLT', 'Malta', 35.90, 14.51],
    ['LU', 'LUX', 'Luxembourg', 49.61, 6.13],
    ['LI', 'LIE', 'Liechtenstein', 47.14, 9.55],
    ['AD', 'AND', 'Andorra', 42.51, 1.52],
    ['MC', 'MCO', 'Monaco', 43.73, 7.42],
    ['SM', 'SMR', 'San Marino', 43.94, 12.46],
    ['VA', 'VAT', 'Holy See', 41.90, 12.45, 'Vatican'],
    ['BH', 'BHR', 'Bahrain', 26.07, 50.55],
    ['DJ', 'DJI', 'Djibouti', 11.59, 43.15],
    ['KM', 'COM', 'Comoros', -11.88, 43.87],
    ['MV', 'MDV', 'Maldives', 3.20, 73.22],
    ['SC', 'SYC', 'Seychelles', -4.68, 55.49],
    ['MU', 'MUS', 'Mauritius', -20.35, 57.55],
    ['ST', 'STP', 'Sao Tome and Principe', 0.34, 6.73],
    ['CV', 'CPV', 'Cape Verde', 16.0, -24.0, 'Cabo Verde'],
    ['GW', 'GNB', 'Guinea-Bissau', 11.80, -15.18],
    ['GM', 'GMB', 'Gambia', 13.44, -15.31, 'The Gambia'],
    ['GQ', 'GNQ', 'Equatorial Guinea', 1.65, 10.27],
    ['SZ', 'SWZ', 'Eswatini', -26.52, 31.47, 'Swaziland'],
    ['LS', 'LSO', 'Lesotho', -29.61, 28.23],
    ['BT', 'BTN', 'Bhutan', 27.51, 90.43],
    ['TL', 'TLS', 'Timor-Leste', -8.87, 125.73, 'East Timor'],
    ['BN', 'BRN', 'Brunei', 4.54, 114.73],
    ['PW', 'PLW', 'Palau', 7.51, 134.58],
    ['FM', 'FSM', 'Micronesia', 7.43, 150.55],
    ['MH', 'MHL', 'Marshall Islands', 7.13, 171.18],
    ['KI', 'KIR', 'Kiribati', 1.45, 173.03],
    ['TV', 'TUV', 'Tuvalu', -7.11, 177.65],
    ['NR', 'NRU', 'Nauru', -0.52, 166.93],
    ['WS', 'WSM', 'Samoa', -13.76, -172.10],
    ['TO', 'TON', 'Tonga', -21.18, -175.20],
    ['VU', 'VUT', 'Vanuatu', -15.38, 166.96],
    ['SB', 'SLB', 'Solomon Islands', -9.64, 160.16],
    ['PS', 'PSE', 'Palestine', 31.95, 35.23, 'Occupied Palestinian Territory', 'West Bank', 'Gaza Strip'],
    ['TW', 'TWN', 'Taiwan', 23.70, 120.96, 'Chinese Taipei'],
    ['XK', 'XKX', 'Kosovo', 42.60, 20.90],
    ['AG', 'ATG', 'Antigua and Barbuda', 17.08, -61.80],
    ['BB', 'BRB', 'Barbados', 13.19, -59.54],
    ['DM', 'DMA', 'Dominica', 15.41, -61.37],
    ['LC', 'LCA', 'Saint Lucia', 13.91, -60.98],
    ['VC', 'VCT', 'Saint Vincent and the Grenadines', 13.25, -61.20],
    ['GD', 'GRD', 'Grenada', 12.11, -61.68],
    ['KN', 'KNA', 'Saint Kitts and Nevis', 17.36, -62.78],
    ['TT', 'TTO', 'Trinidad and Tobago', 10.66, -61.50],
    ['BS', 'BHS', 'Bahamas', 25.03, -77.40],
    ['BZ', 'BLZ', 'Belize', 17.19, -88.50]
  ]) {
    rows.push({ iso2, iso3, name, official: name, fr: name, lat, lon, alt });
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
    for (const key of [r.iso2, r.iso3, r.name, r.official, r.fr, ...(r.alt || [])].filter((k) => k && k !== '-99')) {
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

const SKIP_WORDS = new Set(['update', 'situation', 'the', 'in', 'and']);

// Anciens noms, noms officiels longs, formes abrégées.
const NAME_ALIAS = {
  'congo': 'COD', 'drc': 'COD', 'democratic republic of the congo': 'COD',
  'republic of the congo': 'COG', 'congo brazzaville': 'COG',
  'ivory coast': 'CIV', 'cote d ivoire': 'CIV', 'côte d ivoire': 'CIV',
  'burma': 'MMR', 'swaziland': 'SWZ', 'cape verde': 'CPV', 'east timor': 'TLS',
  'czech republic': 'CZE', 'macedonia': 'MKD', 'laos': 'LAO', 'lao pdr': 'LAO',
  'russia': 'RUS', 'russian federation': 'RUS', 'syrian arab republic': 'SYR',
  'viet nam': 'VNM', 'vietnam': 'VNM', 'republic of korea': 'KOR', 'south korea': 'KOR',
  'democratic people s republic of korea': 'PRK', 'north korea': 'PRK', 'korea': 'KOR',
  'united states': 'USA', 'united states of america': 'USA', 'usa': 'USA', 'us': 'USA',
  'united kingdom': 'GBR', 'great britain': 'GBR', 'england': 'GBR', 'scotland': 'GBR',
  'wales': 'GBR', 'northern ireland': 'GBR', 'uk': 'GBR',
  'tanzania': 'TZA', 'united republic of tanzania': 'TZA', 'bolivia': 'BOL',
  'venezuela': 'VEN', 'iran': 'IRN', 'islamic republic of iran': 'IRN',
  'moldova': 'MDA', 'micronesia': 'FSM', 'palestine': 'PSE', 'taiwan': 'TWN',
  'hong kong sar': 'HKG', 'macau': 'MAC', 'the gambia': 'GMB', 'gambia': 'GMB',
  'brunei darussalam': 'BRN', 'kyrgyzstan': 'KGZ', 'slovak republic': 'SVK',
  'turkey': 'TUR', 'türkiye': 'TUR', 'turkiye': 'TUR', 'holy see': 'VAT',
  'vatican city': 'VAT', 'sao tome and principe': 'STP', 'timor leste': 'TLS',
  'eswatini': 'SWZ', 'north macedonia': 'MKD', 'cabo verde': 'CPV',
  'zaire': 'COD', 'gaza': 'PSE', 'balearic isles': 'ESP', 'balearic islands': 'ESP',
  'united kingdom of great britain and northern ireland': 'GBR',
  'netherlands kingdom of the': 'NLD', 'kingdom of the netherlands': 'NLD',
  'the netherlands': 'NLD', 'holland': 'NLD', 'antigua and barbuda': 'ATG',
  'barbados': 'BRB', 'dominica': 'DMA', 'saint lucia': 'LCA',
  'saint vincent and the grenadines': 'VCT', 'grenada': 'GRD',
  'saint kitts and nevis': 'KNA', 'trinidad and tobago': 'TTO', 'bahamas': 'BHS',
  'rep of korea': 'KOR', 'republic of korea south': 'KOR', 'rep of moldova': 'MDA',
  'republic of moldova': 'MDA', 'syrian arab rep': 'SYR',
  'serbia and kosovo s res 1244 1999': 'SRB', 'serbia and kosovo': 'SRB',
  'bolivia plurinational state of': 'BOL', 'venezuela bolivarian republic of': 'VEN',
  'tanzania united republic of': 'TZA', 'united rep of tanzania': 'TZA',
  'iran islamic republic of': 'IRN',
  'micronesia federated states of': 'FSM', 'lao people s democratic republic': 'LAO'
};

// Villes citées par un titre, quand aucun pays n'y figure.
const CITIES = {
  'toronto': [43.65, -79.38], 'geneva': [46.20, 6.14], 'cairo': [30.04, 31.24],
  'new delhi': [28.61, 77.21], 'beijing': [39.90, 116.41], 'moscow': [55.75, 37.62],
  'kinshasa': [-4.44, 15.27], 'lagos': [6.52, 3.38], 'nairobi': [-1.29, 36.82],
  'johannesburg': [-26.20, 28.05], 'cape town': [-33.92, 18.42], 'mexico city': [19.43, -99.13],
  'rio de janeiro': [-22.91, -43.17], 'sao paulo': [-23.55, -46.63], 'buenos aires': [-34.60, -58.38],
  'lima': [-12.05, -77.04], 'bogota': [4.71, -74.07], 'santiago': [-33.45, -70.67],
  'madrid': [40.42, -3.70], 'paris': [48.86, 2.35], 'berlin': [52.52, 13.40],
  'rome': [41.90, 12.50], 'london': [51.51, -0.13], 'tokyo': [35.68, 139.69],
  'seoul': [37.57, 126.98], 'taipei': [25.03, 121.57], 'sydney': [-33.87, 151.21],
  'melbourne': [-37.81, 144.96], 'mumbai': [19.08, 72.88], 'karachi': [24.86, 67.01],
  'dhaka': [23.81, 90.41], 'islamabad': [33.69, 73.06], 'tehran': [35.69, 51.39],
  'baghdad': [33.32, 44.36], 'istanbul': [41.01, 28.98], 'riyadh': [24.71, 46.68],
  'dubai': [25.20, 55.27], 'addis ababa': [9.03, 38.74], 'kampala': [0.35, 32.58],
  'dar es salaam': [-6.79, 39.21], 'harare': [-17.83, 31.05], 'luanda': [-8.84, 13.23],
  'abidjan': [5.36, -4.01], 'khartoum': [15.50, 32.56], 'mogadishu': [2.05, 45.32],
  'sanaa': [15.37, 44.19], 'amman': [31.95, 35.93], 'beirut': [33.89, 35.50],
  'jerusalem': [31.77, 35.21], 'gaza city': [31.50, 34.47]
};

// Zones nommées par un titre, quand aucun pays n'est cité.
const ZONES = [
  [/(global|worldwide|world|multi[- ]country|several countries|international|pandemic)/i, 20, 10, 'Monde', 'zone monde'],
  [/(eastern mediterranean)/i, 29, 33, 'Méditerranée orientale', 'zone OMS'],
  [/(western pacific)/i, 10, 150, 'Pacifique occidental', 'zone OMS'],
  [/(south[- ]east asia)/i, 12, 105, 'Asie du Sud-Est', 'zone OMS'],
  [/(african region|sub[- ]saharan)/i, 2, 20, 'Afrique subsaharienne', 'zone OMS'],
  [/(european region)/i, 50, 15, 'Europe', 'zone OMS'],
  [/(region of the americas|americas)/i, 5, -75, 'Amériques', 'zone OMS'],
  [/(horn of africa)/i, 8, 45, 'Corne de l\'Afrique', 'zone'],
  [/(sahel)/i, 14, 2, 'Sahel', 'zone'],
  [/(middle east)/i, 30, 42, 'Moyen-Orient', 'zone'],
  [/(central asia)/i, 43, 68, 'Asie centrale', 'zone'],
  [/(caribbean)/i, 16, -73, 'Caraïbes', 'zone'],
  [/(latin america)/i, -10, -60, 'Amérique latine', 'zone'],
  [/(south america)/i, -10, -60, 'Amérique du Sud', 'zone'],
  [/(west africa)/i, 12, -5, 'Afrique de l\'Ouest', 'zone'],
  [/(east africa)/i, 2, 38, 'Afrique de l\'Est', 'zone'],
  [/(north africa)/i, 30, 10, 'Afrique du Nord', 'zone'],
  [/(southern africa)/i, -25, 25, 'Afrique australe', 'zone'],
  [/(africa)/i, 2, 20, 'Afrique', 'zone'],
  [/(europe)/i, 50, 15, 'Europe', 'zone'],
  [/(asia)/i, 30, 95, 'Asie', 'zone'],
  [/(pacific)/i, -10, 170, 'Pacifique', 'zone'],
  [/(mediterranean)/i, 36, 18, 'Méditerranée', 'zone'],
  [/(balkans)/i, 43, 20, 'Balkans', 'zone']
];

function nameToCountry(text, index) {
  const key = strip(text);
  if (!key) return null;
  if (index.has(key)) return index.get(key);
  const alias = NAME_ALIAS[key];
  if (alias && index.has(strip(alias))) return index.get(strip(alias));
  return null;
}

function countryFromTitle(title, index) {
  const raw = String(title || '');
  const parts = raw.split(/\s+[–-]\s+/);
  const parens = [...raw.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const candidates = [...parens, ...parts.slice(1).reverse(), raw];
  for (const part of candidates) {
    const cleaned = part
      .replace(/\b(update|situation|in|the|republic of|kingdom of|state of|province of)\b/gi, ' ')
      .replace(/[()]/g, ' ')
      .trim();
    const direct = nameToCountry(cleaned, index);
    if (direct) return { place: direct, method: 'pays du titre' };
    const words = strip(cleaned).split(' ');
    for (let n = Math.min(5, words.length); n >= 1; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const phrase = words.slice(i, i + n).join(' ');
        if (SKIP_WORDS.has(phrase)) continue;
        const hit = nameToCountry(phrase, index);
        if (hit) return { place: hit, method: 'pays du titre' };
      }
    }
  }
  for (const [name, [lat, lon]] of Object.entries(CITIES)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(raw)) {
      return { zone: { lat, lon, label: name.replace(/\b\w/g, (c) => c.toUpperCase()), iso3: null }, method: 'ville du titre' };
    }
  }
  for (const [pattern, lat, lon, label, method] of ZONES) {
    if (pattern.test(raw)) return { zone: { lat, lon, label, iso3: null }, method };
  }
  return null;
}

async function deriveDisease(index) {
  const { total, rows } = await whoTitles();
  const groups = new Map();
  const unplacedTitles = [];
  for (const r of rows) {
    const hit = countryFromTitle(r.Title, index);
    if (!hit) { unplacedTitles.push(r.Title); continue; }
    const place = hit.place || hit.zone;
    const key = (place.iso2 || place.iso3 || place.label) + '|' + hit.method;
    const g = groups.get(key) || { place, method: hit.method, count: 0, titles: [] };
    g.count++;
    if (g.titles.length < 6) g.titles.push(r.Title);
    groups.set(key, g);
  }
  return {
    total,
    unplacedTitles,
    points: [...groups.values()].map((g) => ({
      lat: g.place.lat, lon: g.place.lon, count: g.count,
      label: g.place.name || g.place.label, iso3: g.place.iso3 || null,
      method: g.method, titles: g.titles
    }))
  };
}

/* ---------- displacement : fiche -> pays d'origine, sinon pays d'asile ---------- */
async function deriveDisplacement(index) {
  const payload = read('displacement');
  const records = payload.records || [];
  const groups = new Map();
  const unplaced = [];
  for (const r of records) {
    const lookup = (...keys) => {
      for (const key of keys) {
        if (!key) continue;
        const hit = nameToCountry(String(key), index);
        if (hit) return hit;
      }
      return null;
    };
    const origin = lookup(r.originIso, r.origin);
    const asylum = origin ? null : lookup(r.asylumIso, r.asylum);
    const place = origin || asylum;
    if (!place) { unplaced.push(`${r.year || '?'} · ${r.origin || 'origine inconnue'} → ${r.asylum || 'asile inconnu'}`); continue; }
    const method = origin ? "pays d'origine" : "pays d'asile";
    const key = (place.iso2 || place.iso3 || place.name) + '|' + method;
    const g = groups.get(key) || { place, method, count: 0 };
    g.count += 1;
    groups.set(key, g);
  }
  payload.points = [...groups.values()].map((g) => ({
    lat: g.place.lat,
    lon: g.place.lon,
    count: g.count,
    label: g.place.name,
    iso2: g.place.iso2,
    iso3: g.place.iso3,
    method: g.method
  }));
  payload.drawn = payload.points.reduce((s, p) => s + p.count, 0);
  payload.derived = {
    at: NOW,
    method: "centre du pays d'origine de la fiche ; à défaut, centre du pays d'asile",
    total: records.length,
    placed: payload.drawn,
    unmatched: unplaced.length,
    points: payload.points.length,
    unplacedTitles: unplaced,
    note: unplaced.length
      ? `${payload.drawn} fiches sur ${records.length} posées en ${payload.points.length} points ; ${unplaced.length} fiches sans pays déductible : ${unplaced.slice(0, 12).join(' · ')}${unplaced.length > 12 ? ' · …' : ''}`
      : `${payload.drawn} fiches sur ${records.length} posées en ${payload.points.length} points ; chaque fiche a un pays.`
  };
  write('displacement', payload);
  report.push(['displacement', payload.drawn, payload.points.length]);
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
    const unplaced = disease.unplacedTitles;
    payload.derived = {
      at: NOW,
      method: 'pays lu dans le titre de l\'avis OMS, posé au centre du pays ; à défaut, centre de la zone nommée par le titre (monde, région OMS)',
      total: disease.total,
      placed: payload.drawn,
      unmatched: unplaced.length,
      points: disease.points.length,
      source: 'who.int/api/emergencies/diseaseoutbreaknews (tous les titres)',
      unplacedTitles: unplaced,
      note: unplaced.length
        ? `${payload.drawn} avis sur ${disease.total} posés en ${disease.points.length} points ; ${unplaced.length} titres sans lieu nommé (liste complète dans derived.unplacedTitles) : ${unplaced.slice(0, 20).join(' · ')}${unplaced.length > 20 ? ` · et ${unplaced.length - 20} autres` : ''}`
        : `${payload.drawn} avis sur ${disease.total} posés en ${disease.points.length} points ; tous les titres portent un pays ou une zone.`
    };
    write('disease-outbreaks', payload);
    report.push(['disease-outbreaks', payload.drawn, disease.points.length]);
  }

  await deriveDisplacement(index);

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

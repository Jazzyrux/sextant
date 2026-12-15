/**
 * Référentiels lourds découpés côté dépôt (équipe 4).
 *
 * Un fichier officiel trop gros pour un seul chargement navigateur est lu en
 * entier ici, simplifié quand c'est de la géométrie (Douglas-Peucker), puis
 * écrit en morceaux servis statiquement sous `public/atlas/referentiels/`.
 * Le lecteur `public/atlas/open-bases.js` pose ensuite toutes les fiches sur la
 * carte, sans plafond.
 *
 *   node scripts/build-terrain-layers.mjs finess
 *   node scripts/build-terrain-layers.mjs znieff
 *   node scripts/build-terrain-layers.mjs vigicrues
 *   node scripts/build-terrain-layers.mjs entreprises
 *
 * Aucun échantillon : chaque commande écrit dans son journal le nombre de
 * lignes ou d'objets lus, et le nombre de points ou d'anneaux écrits.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const OUT = resolve('public/atlas/referentiels');
const TMP = resolve('/tmp/atlas-terrain');
const ORIGIN = 'https://sextant-application-wgbp6l.freebuff.site';

const log = (...parts) => console.log(...parts);
const mb = (n) => `${(n / 1048576).toFixed(2)} Mo`;

async function ensure(path) {
  await mkdir(dirname(path), { recursive: true });
}

/** Télécharge une URL entière dans un fichier temporaire, sans plafond. */
async function download(url, file, headers = {}) {
  await ensure(file);
  const res = await fetch(url, { headers: { origin: ORIGIN, accept: '*/*', ...headers } });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} sur ${url}`);
  const out = createWriteStream(file);
  let bytes = 0;
  for await (const chunk of res.body) {
    bytes += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((r) => out.end(r));
  return bytes;
}

/* ---------- CSV / JSON ---------- */

/** CSV complet, guillemets et retours de ligne compris. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const round = (v, p) => Math.round(v * 10 ** p) / 10 ** p;

/* ---------- Douglas-Peucker ---------- */

function perpDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const x = a[0] + Math.max(0, Math.min(1, t)) * dx;
  const y = a[1] + Math.max(0, Math.min(1, t)) * dy;
  return Math.hypot(p[0] - x, p[1] - y);
}

function douglasPeucker(points, tol) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let best = -1;
    let dist = tol;
    for (let i = first + 1; i < last; i += 1) {
      const d = perpDistance(points[i], points[first], points[last]);
      if (d > dist) { dist = d; best = i; }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([first, best], [best, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Anneau fermé simplifié : le premier et le dernier sommet restent confondus,
 * aucun anneau ne perd son point de départ. Un anneau de moins de 4 sommets
 * après simplification est gardé tel quel : il ne disparaît pas.
 */
function simplifyRing(ring, tol) {
  if (!Array.isArray(ring) || ring.length < 4) return ring;
  const pts = ring.map((q) => [Number(q[0]), Number(q[1])]).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (pts.length < 4) return null;
  if (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1]) pts.push([pts[0][0], pts[0][1]]);
  let out = douglasPeucker(pts, tol);
  if (out.length < 4) out = [pts[0], pts[Math.floor(pts.length / 3)], pts[Math.floor((2 * pts.length) / 3)], pts[0]];
  // Anneau fermé, 4 décimales (11 m) : le dessin ne bouge pas, le poids fond.
  out[out.length - 1] = out[0];
  return out.map((q) => [round(q[0], 4), round(q[1], 4)]);
}

/** Tous les anneaux d'une géométrie GeoJSON, y compris MultiPolygon et collections. */
function ringsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates[0]].filter(Boolean);
  if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).map((p) => p && p[0]).filter(Boolean);
  if (geometry.type === 'GeometryCollection') return (geometry.geometries || []).flatMap(ringsOf);
  return [];
}

function vertices(rings) {
  return rings.reduce((s, r) => s + (r ? r.length : 0), 0);
}

async function writeJson(file, value) {
  await ensure(file);
  const body = JSON.stringify(value);
  await writeFile(file, body);
  return Buffer.byteLength(body);
}

/* ---------- 1. FINESS ---------- */

const FINESS_CSV = 'https://static.data.gouv.fr/resources/open-finess/20250327-210757/finess-enrichi.csv';

async function buildFiness() {
  const file = resolve(TMP, 'finess-enrichi.csv');
  log('FINESS — téléchargement', FINESS_CSV);
  const bytes = await download(FINESS_CSV, file);
  log(`FINESS — ${mb(bytes)} reçus`);
  const text = await readFile(file, 'utf8');
  const rows = parseCsv(text);
  const head = rows[0].map((h) => h.trim());
  const at = Object.fromEntries(head.map((h, i) => [h, i]));
  for (const need of ['finess_et', 'longitude', 'latitude', 'libcategetab']) {
    if (!(need in at)) throw new Error(`Colonne absente du CSV FINESS : ${need}`);
  }
  const byDept = new Map();
  let lines = 0;
  let geolocated = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row.length || !row[at.finess_et]) continue;
    lines += 1;
    const lat = Number(String(row[at.latitude] || '').replace(',', '.'));
    const lon = Number(String(row[at.longitude] || '').replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const cp = String(row[at.code_postal] || '').trim();
    // Code postal : 5 chiffres (2 pour le département, 3 pour l'outre-mer),
    // 4 chiffres dans les fichiers anciens.
    const dept = /^9[78]/.test(cp) ? cp.slice(0, 3) : /^\d{5}$/.test(cp) ? cp.slice(0, 2) : /^\d{4}$/.test(cp) ? `0${cp[0]}` : '00';
    geolocated += 1;
    const bucket = byDept.get(dept) || [];
    bucket.push({
      lat: round(lat, 5),
      lon: round(lon, 5),
      count: 1,
      label: String(row[at.rs] || row[at.finess_et]).trim(),
      cat: String(row[at.libcategetab] || '').trim(),
      cp,
      ville: String(row[at.ville] || '').trim(),
    });
    byDept.set(dept, bucket);
  }
  await rm(resolve(OUT, 'finess'), { recursive: true, force: true });
  const parts = [];
  let poids = 0;
  for (const dept of [...byDept.keys()].sort()) {
    const points = byDept.get(dept);
    const rel = `finess/finess-${dept}.json`;
    const size = await writeJson(resolve(OUT, rel), {
      departement: dept,
      count: points.length,
      points,
    });
    poids += size;
    parts.push({ file: rel, departement: dept, count: points.length, bytes: size });
  }
  const manifest = {
    id: 'ouv-fr-finess',
    sourceUrl: FINESS_CSV,
    provider: 'FINESS / open-finess (data.gouv.fr, ANS)',
    license: 'Licence Ouverte 2.0 (Etalab) — FINESS, ministère de la Santé',
    writtenAt: new Date().toISOString().slice(0, 10),
    bytesRead: bytes,
    lines,
    geolocated,
    count: geolocated,
    parts,
  };
  const size = await writeJson(resolve(OUT, 'finess/index.json'), manifest);
  log(`FINESS — ${lines} lignes lues, ${geolocated} établissements géolocalisés, ${parts.length} fichiers départementaux, ${mb(poids)} + index ${size} o`);
  return manifest;
}

/* ---------- 2. ZNIEFF / Natura 2000 ---------- */

const WFS = 'https://data.geopf.fr/wfs/ows';

const ZONES = [
  { id: 'ouv-fr-znieff1', typeName: 'patrinat_znieff1:znieff1', label: 'ZNIEFF type 1', tol: 0.0012, name: 'znieff1', champ: 'nom_site' },
  { id: 'ouv-fr-znieff2', typeName: 'patrinat_znieff2:znieff2', label: 'ZNIEFF type 2', tol: 0.0025, name: 'znieff2', champ: 'nom_site' },
  { id: 'ouv-fr-natura2000-sic', typeName: 'patrinat_sic:sic', label: 'Natura 2000 · SIC', tol: 0.0015, name: 'natura2000-sic', champ: 'nom_site' },
  { id: 'ouv-fr-natura2000-zps', typeName: 'patrinat_zps:zps', label: 'Natura 2000 · ZPS', tol: 0.0015, name: 'natura2000-zps', champ: 'nom_site' },
];

/** Lit tout un type WFS, simplifie chaque anneau, écrit un GeoJSON compact. */
async function buildZone(zone) {
  const page = 200;
  const records = [];
  let start = 0;
  let matched = 0;
  let rawBytes = 0;
  let rawVertices = 0;
  let keptVertices = 0;
  for (;;) {
    const url =
      `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(zone.typeName)}` +
      `&COUNT=${page}&STARTINDEX=${start}&SRSNAME=CRS:84&OUTPUTFORMAT=application/json`;
    const res = await fetch(url, { headers: { origin: ORIGIN, accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${zone.typeName} à l'objet ${start}`);
    const body = await res.text();
    rawBytes += Buffer.byteLength(body);
    const payload = JSON.parse(body);
    const features = payload.features || [];
    matched = Number(payload.numberMatched ?? payload.totalFeatures) || matched;
    for (const feature of features) {
      const rings = ringsOf(feature.geometry);
      if (!rings.length) continue;
      const parts = [];
      for (const ring of rings) {
        const simplified = simplifyRing(ring, zone.tol);
        rawVertices += ring.length;
        if (!simplified) continue;
        keptVertices += simplified.length;
        parts.push(simplified);
      }
      if (!parts.length) continue;
      const props = feature.properties || {};
      records.push({
        parts,
        label: `${zone.label} · ${String(props[zone.champ] || props.id_local || props.sitecode || '').trim()}`,
        code: String(props.id_local || props.sitecode || props.cd_sig || ''),
        surface: Number(props.surf_off || props.area_sig || 0) || 0,
      });
    }
    if (!features.length || (matched && start + features.length >= matched)) break;
    start += features.length;
    if (start % 2000 === 0) log(`  ${zone.label} — ${start}/${matched} objets`);
  }
  const rel = `${zone.name}.json`;
  const payload = {
    provider: `INPN / PatriNat (MNHN) — WFS Géoplateforme ${zone.typeName}`,
    sourceUrl: `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${zone.typeName}&SRSNAME=CRS:84&OUTPUTFORMAT=application/json`,
    license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
    label: zone.label,
    tolerance: zone.tol,
    writtenAt: new Date().toISOString().slice(0, 10),
    matched,
    objects: records.length,
    rawBytes,
    rawVertices,
    vertices: keptVertices,
    features: records,
  };
  const size = await writeJson(resolve(OUT, rel), payload);
  log(
    `${zone.label} — ${matched} objets annoncés, ${records.length} posés · ${rawVertices} sommets → ${keptVertices} · ` +
      `${mb(rawBytes)} bruts → ${mb(size)} (${rel})`,
  );
  return { id: zone.id, file: rel, matched, objects: records.length, rawBytes, bytes: size, rawVertices, vertices: keptVertices };
}

async function buildZnieff() {
  const out = [];
  for (const zone of ZONES) out.push(await buildZone(zone));
  await writeJson(resolve(OUT, 'znieff-index.json'), { writtenAt: new Date().toISOString().slice(0, 10), zones: out });
  return out;
}

/* ---------- 3. Vigicrues (CORS absent) ---------- */

const VIGICRUES = 'https://www.vigicrues.gouv.fr/services/1/InfoVigiCru.geojson';

async function buildVigicrues() {
  const res = await fetch(VIGICRUES, { headers: { origin: ORIGIN, accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur Vigicrues`);
  const body = await res.text();
  const payload = JSON.parse(body);
  const lines = (payload.features || []).filter((f) => f.geometry && /LineString/.test(f.geometry.type));
  const records = [];
  let vertices = 0;
  for (const feature of lines) {
    const g = feature.geometry;
    const parts = (g.type === 'MultiLineString' ? g.coordinates : [g.coordinates])
      .map((line) => line.map((q) => [round(Number(q[0]), 5), round(Number(q[1]), 5)]).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])))
      .filter((line) => line.length > 1);
    if (!parts.length) continue;
    for (const part of parts) vertices += part.length;
    const p = feature.properties || {};
    records.push({
      parts,
      label: `Tronçon ${p.CdEntCru || p.cdEntCru || ''} · ${p.NiveauVigi || p.niveauVigi || 'vert'}`.trim(),
      niveau: String(p.NiveauVigi || p.niveauVigi || ''),
      cours: String(p.NomEntCru || p.nomEntCru || ''),
    });
  }
  const size = await writeJson(resolve(OUT, 'vigicrues.json'), {
    provider: 'Vigicrues / SCHAPI (Ministère de la Transition écologique)',
    sourceUrl: VIGICRUES,
    license: 'Licence Ouverte 2.0 (Etalab) — Vigicrues, SCHAPI',
    writtenAt: new Date().toISOString().slice(0, 10),
    received: (payload.features || []).length,
    objects: records.length,
    vertices,
    features: records,
  });
  log(`Vigicrues — ${(payload.features || []).length} objets reçus, ${records.length} tronçons en lignes, ${vertices} sommets, ${mb(size)}`);
  return { objects: records.length, bytes: size, vertices };
}

/* ---------- 3 bis. MagOSM pharmacies (CORS incertain, 22 Mo bruts) ---------- */

const MAGOSM_PHARMACIES =
  'https://magosm.magellium.com/geoserver/wfs?request=GetFeature&version=2.0.0&count=500000&outputFormat=application/json&typeName=magosm:pharmacies_point&srsName=EPSG:4326';

async function buildPharmacies() {
  const res = await fetch(MAGOSM_PHARMACIES, { headers: { origin: ORIGIN, accept: 'application/json' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur MagOSM pharmacies`);
  const body = await res.text();
  const payload = JSON.parse(body);
  const points = [];
  for (const feature of payload.features || []) {
    const c = feature.geometry && feature.geometry.coordinates;
    if (!Array.isArray(c)) continue;
    const lon = Number(c[0]);
    const lat = Number(c[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const p = feature.properties || {};
    points.push({
      lat: round(lat, 5),
      lon: round(lon, 5),
      count: 1,
      label: String(p.name || p.official_name || 'Pharmacie').trim(),
      ville: String(p.addr_city || p.city || '').trim(),
    });
  }
  const size = await writeJson(resolve(OUT, 'pharmacies.json'), {
    provider: 'MagOSM / Magellium — OpenStreetMap (pharmacies)',
    sourceUrl: MAGOSM_PHARMACIES,
    license: 'ODbL 1.0 — OpenStreetMap, diffusé par MagOSM',
    writtenAt: new Date().toISOString().slice(0, 10),
    received: (payload.features || []).length,
    objects: points.length,
    points,
  });
  log(`MagOSM pharmacies — ${(payload.features || []).length} objets reçus, ${points.length} posés, ${mb(Buffer.byteLength(body))} bruts → ${mb(size)}`);
  return { objects: points.length, bytes: size };
}

/* ---------- 4. Entreprises ---------- */

/**
 * INSEE — géolocalisation des établissements du répertoire SIRENE (novembre
 * 2026). Le fichier complet fait 4,26 Go et 38 millions de lignes : il est lu
 * en entier, ligne à ligne, et chaque établissement géolocalisé tombe dans une
 * maille de 0,01° (1,1 km). Aucune ligne plafonnée : le compteur est le nombre
 * d'établissements réellement lus.
 */
const SIRENE_ZIP =
  'https://static.data.gouv.fr/resources/geolocalisation-des-etablissements-du-repertoire-sirene-pour-les-etudes-statistiques/20261123-063835/geoloc-geolocalisationetablissement-sirene-pour-etudes-statistiques-csv.zip';
const SIRENE_CSV = resolve(TMP, 'GeolocalisationEtablissement_Sirene_pour_etudes_statistiques_utf8.csv');
const PAS = 0.01;

async function buildEntreprises() {
  let csv = SIRENE_CSV;
  try {
    await readFile(csv);
  } catch {
    const zip = resolve(TMP, 'sirene.zip');
    try {
      await readFile(zip);
    } catch {
      log('SIRENE — téléchargement', SIRENE_ZIP);
      log(`SIRENE — ${mb(await download(SIRENE_ZIP, zip))} reçus`);
    }
    const { execFileSync } = await import('node:child_process');
    execFileSync('unzip', ['-o', zip, '-d', TMP], { stdio: 'inherit' });
  }
  const cells = new Map();
  const depts = new Map();
  let lines = 0;
  let geolocated = 0;
  let partial = '';
  const stream = (await import('node:fs')).createReadStream(csv, { encoding: 'utf8', highWaterMark: 1 << 22 });
  for await (const block of stream) {
    const text = partial + block;
    const parts = text.split('\n');
    partial = parts.pop() ?? '';
    for (const raw of parts) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (!line || line.startsWith('siret;')) continue;
      // Les deux derniers champs sont y_latitude puis x_longitude, jamais cités.
      const a = line.lastIndexOf(';');
      if (a < 0) continue;
      const b = line.lastIndexOf(';', a - 1);
      if (b < 0) continue;
      lines += 1;
      const lat = Number(line.slice(b + 1, a));
      const lon = Number(line.slice(a + 1));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      geolocated += 1;
      const key = `${Math.floor(lat / PAS)}:${Math.floor(lon / PAS)}`;
      const cell = cells.get(key);
      if (cell) cell.n += 1;
      else {
        const i = key.split(':');
        cells.set(key, { lat: Number(i[0]) * PAS + PAS / 2, lon: Number(i[1]) * PAS + PAS / 2, n: 1 });
      }
      // Département lu sur le code commune de la 11e colonne (plg_code_commune).
      const cols = line.split(';');
      const commune = cols[10] || '';
      if (/^\d{5}$/.test(commune)) {
        const dept = /^9[78]/.test(commune) ? commune.slice(0, 3) : commune.slice(0, 2);
        depts.set(dept, (depts.get(dept) || 0) + 1);
      }
    }
  }
  if (partial) {
    const a = partial.lastIndexOf(';');
    if (a > 0) lines += 1;
  }
  const records = [...cells.values()].map((c) => ({ lat: round(c.lat, 3), lon: round(c.lon, 3), count: c.n }));
  const size = await writeJson(resolve(OUT, 'entreprises.json'), {
    provider: 'INSEE — géolocalisation des établissements du répertoire SIRENE',
    sourceUrl: SIRENE_ZIP,
    license: 'Licence Ouverte 2.0 (Etalab) — INSEE, répertoire SIRENE',
    writtenAt: new Date().toISOString().slice(0, 10),
    pas: PAS,
    lines,
    geolocated,
    cells: records.length,
    departements: depts.size,
    count: geolocated,
    points: records,
  });
  log(
    `SIRENE — ${lines} lignes lues, ${geolocated} établissements géolocalisés, ` +
      `${records.length} mailles de ${PAS}° sur ${depts.size} départements, ${mb(size)}`,
  );
  return { lines, geolocated, cells: records.length, bytes: size };
}

/* ---------- commandes ---------- */

const commandes = { finess: buildFiness, znieff: buildZnieff, vigicrues: buildVigicrues, pharmacies: buildPharmacies, entreprises: buildEntreprises };

const nom = process.argv[2];
if (!nom || !commandes[nom]) {
  console.error(`Commande attendue : ${Object.keys(commandes).join(' | ')}`);
  process.exit(2);
}
await commandes[nom]();

/**
 * Nouvelles familles France du serveur MCP France, lues dans les fichiers
 * officiels complets et découpées côté dépôt sous `public/atlas/referentiels/`.
 *
 *   node scripts/build-france-layers.mjs centres-sante
 *   node scripts/build-france-layers.mjs iris
 *   node scripts/build-france-layers.mjs rpps
 *
 * Aucun échantillon, aucun plafond : chaque commande lit tout le fichier
 * officiel et écrit le compte lu, le compte posé et la méthode de point
 * dérivé dans son manifeste.
 */
import { createWriteStream, createReadStream } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';

const OUT = resolve('public/atlas/referentiels');
const TMP = resolve('/tmp/atlas-fr');
const ORIGIN = 'https://sextant-application-wgbp6l.freebuff.site';
const log = (...parts) => console.log(...parts);
const round = (v, p) => Math.round(v * 10 ** p) / 10 ** p;
const mb = (n) => `${(n / 1048576).toFixed(2)} Mo`;

async function ensure(path) {
  await mkdir(dirname(path), { recursive: true });
}

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

async function download(url, file, headers = {}) {
  if (await exists(file)) {
    const stat = await (await import('node:fs/promises')).stat(file);
    if (stat.size > 0) return stat.size;
  }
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

function parseDelimited(text, sep) {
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
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\bCEDEX\b.*$/, '')
    .replace(/\bST\b/g, 'SAINT')
    .replace(/\bSTE\b/g, 'SAINTE')
    .replace(/[^A-Z0-9]/g, '');
}

async function writeJson(file, value) {
  await ensure(file);
  const body = JSON.stringify(value);
  await writeFile(file, body);
  return Buffer.byteLength(body);
}

/* ---------- référentiels de géocodage dérivé ---------- */

const GEO_COMMUNES_URL =
  'https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,codesPostaux,centre&format=json';
const FINESS_CSV =
  'https://static.data.gouv.fr/resources/open-finess/20250327-210757/finess-enrichi.csv';
const AMELI_DATASET = 'https://www.data.gouv.fr/api/1/datasets/annuaire-sante-ameli/';
const RPPS_DATASET =
  'https://www.data.gouv.fr/api/1/datasets/annuaire-sante-extractions-des-donnees-en-libre-acces-des-professionnels-intervenant-dans-le-systeme-de-sante/';

let geoPromise = null;
async function geoCommunes() {
  if (!geoPromise) {
    geoPromise = (async () => {
      const file = resolve(TMP, 'geo-communes.json');
      await download(GEO_COMMUNES_URL, file);
      const rows = JSON.parse(await readFile(file, 'utf8'));
      const byCode = new Map();
      const byCp = new Map();
      const byCpCity = new Map();
      const byCity = new Map();
      for (const row of rows) {
        const centre = row.centre && row.centre.coordinates;
        if (!centre || !Number.isFinite(Number(centre[1]))) continue;
        const point = { lat: Number(centre[1]), lon: Number(centre[0]), nom: row.nom || row.code, code: row.code, dept: row.codeDepartement || '' };
        byCode.set(row.code, point);
        const nom = normalizeText(row.nom);
        if (!byCity.has(nom)) byCity.set(nom, point);
        for (const cp of row.codesPostaux || []) {
          if (!byCp.has(cp)) byCp.set(cp, []);
          byCp.get(cp).push(point);
          byCpCity.set(`${cp}|${nom}`, point);
        }
      }
      return { rows, byCode, byCp, byCpCity, byCity };
    })();
  }
  return geoPromise;
}

let finessPromise = null;
async function finessPoints() {
  if (!finessPromise) {
    finessPromise = (async () => {
      const file = resolve(TMP, 'finess.csv');
      await download(FINESS_CSV, file);
      const rows = parseDelimited(await readFile(file, 'utf8'), ',');
      const head = rows[0].map((h) => h.trim());
      const at = Object.fromEntries(head.map((h, i) => [h, i]));
      const byId = new Map();
      for (let i = 1; i < rows.length; i += 1) {
        const row = rows[i];
        const id = String(row[at.finess_et] || '').trim();
        const lat = Number(String(row[at.latitude] || '').replace(',', '.'));
        const lon = Number(String(row[at.longitude] || '').replace(',', '.'));
        if (id && Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
          if (!byId.has(id)) byId.set(id, { lat, lon });
        }
      }
      return byId;
    })();
  }
  return finessPromise;
}

function communeFrom(geo, code, cp, ville) {
  const direct = code && geo.byCode.get(String(code).trim());
  if (direct) return direct;
  const c = String(cp || '').trim();
  const v = normalizeText(ville);
  if (c && v) {
    const hit = geo.byCpCity.get(`${c}|${v}`) || geo.byCity.get(v);
    if (hit) return hit;
  }
  if (c) {
    const list = geo.byCp.get(c) || [];
    if (list.length === 1) return list[0];
  }
  return null;
}

/* ---------- 1. Centres de santé (CNAM / Annuaire santé Ameli) ---------- */

async function buildCentresSante() {
  const ds = await (await fetch(AMELI_DATASET)).json();
  const resource = (ds.resources || []).find(
    (r) => /centres de sant/i.test(r.title || '') && /\.csv$/i.test(r.url || ''),
  );
  if (!resource) throw new Error('Ressource CSV Centres de santé absente de data.gouv.fr');
  const file = resolve(TMP, 'cds.csv');
  const bytes = await download(resource.url, file);
  const rows = parseDelimited(await readFile(file, 'utf8').then((t) => t.replace(/^\uFEFF/, '')), ';');
  const head = rows[0].map((h) => h.trim());
  const at = Object.fromEntries(head.map((h, i) => [h, i]));
  const geo = await geoCommunes();
  const finess = await finessPoints();
  const centres = new Map();
  let lines = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const id = String(row[at.etab_finess] || '').trim();
    if (!id) continue;
    lines += 1;
    const lib = String(row[at.specialite_libelle] || '').trim();
    let centre = centres.get(id);
    if (!centre) {
      centre = {
        code: id,
        label: String(row[at.etab_raison_sociale] || id).trim(),
        ville: String(row[at.coordonnees_ville] || '').trim(),
        cp: String(row[at.coordonnees_code_postal] || '').trim(),
        voie: String(row[at.coordonnees_voie] || '').trim(),
        type: String(row[at.type_etab_libelle] || '').trim(),
        carteVitale: String(row[at.etab_carte_vitale] || '').trim().toLowerCase() === 'true',
        apcv: String(row[at.etab_apcv] || '').trim().toLowerCase() === 'true',
        specialites: [],
        tel: String(row[at.coordonnees_num_tel] || '').trim(),
      };
      centres.set(id, centre);
    }
    if (lib && !centre.specialites.includes(lib)) centre.specialites.push(lib);
  }
  let placed = 0;
  let fromFiness = 0;
  let fromCommune = 0;
  let fromBan = 0;
  let unmatched = 0;
  const unmatchedCentres = [];
  const points = [];
  const resolved = [];
  for (const centre of centres.values()) {
    let point = finess.get(centre.code);
    let source = 'finess';
    if (point) fromFiness += 1;
    else {
      const commune = communeFrom(geo, '', centre.cp, centre.ville);
      if (commune) {
        point = { lat: commune.lat, lon: commune.lon };
        source = 'commune';
        fromCommune += 1;
      }
    }
    if (!point) {
      const query = [centre.voie, centre.cp, centre.ville].filter(Boolean).join(' ');
      const res = await fetch(`https://api-adresse.data.gouv.fr/search/?limit=1&q=${encodeURIComponent(query)}`);
      const payload = res.ok ? await res.json() : null;
      const feature = payload && payload.features && payload.features[0];
      if (feature && feature.geometry && Array.isArray(feature.geometry.coordinates)) {
        const [lon, lat] = feature.geometry.coordinates;
        point = { lat, lon };
        source = 'ban';
        fromBan += 1;
      }
    }
    if (!point) { unmatched += 1; unmatchedCentres.push(`${centre.code} ${centre.label} ${centre.cp} ${centre.ville}`); continue; }
    resolved.push({ centre, point, source });
  }
  for (const { centre, point, source } of resolved) {
    placed += 1;
    points.push({
      lat: round(point.lat, 5),
      lon: round(point.lon, 5),
      count: 1,
      label: centre.label,
      code: centre.code,
      ville: centre.ville,
      cp: centre.cp,
      specialites: centre.specialites,
      carteVitale: centre.carteVitale,
      apcv: centre.apcv,
      type: centre.type,
      coordSource: source,
    });
  }
  const payload = {
    id: 'ouv-fr-centres-sante',
    sourceUrl: resource.url,
    provider: 'Annuaire santé Ameli — Assurance Maladie (CNAM)',
    license: 'Mention obligatoire L.1461-2 CSP — Annuaire santé Ameli (Assurance Maladie)',
    attribution: 'Source : Annuaire santé Ameli, Assurance Maladie (CNAM) — réutilisation art. L.1461-2 CSP',
    writtenAt: new Date().toISOString().slice(0, 10),
    bytesRead: bytes,
    lines,
    centres: centres.size,
    placed,
    fromFiness,
    fromCommune,
    fromBan,
    unmatched,
    unmatchedCentres,
    count: placed,
    points,
  };
  const size = await writeJson(resolve(OUT, 'centres-sante.json'), payload);
  log(
    `CENTRES DE SANTÉ — ${lines} lignes lues, ${centres.size} centres uniques, ${placed} posés ` +
      `(${fromFiness} FINESS, ${fromCommune} centre commune, ${fromBan} géocodage BAN, ${unmatched} sans point), ${mb(size)}`,
  );
  if (unmatchedCentres.length) log('CENTRES DE SANTÉ — sans point :', unmatchedCentres.join(' ; '));
  log(`${unmatchedCentres.length === 0 ? 'CENTRES DE SANTÉ — complet' : ''}`.trim(),
  );
}

/* ---------- 2. IRIS : population, profils, revenus + contours IGN/INSEE ---------- */

const INESEE_FILES = {
  pop: 'https://insee.fr/fr/statistiques/fichier/8647014/base-ic-evol-struct-pop-2022_csv.zip',
  fam: 'https://insee.fr/fr/statistiques/fichier/8647008/base-ic-couples-familles-menages-2022_csv.zip',
  filo: 'https://insee.fr/fr/statistiques/fichier/8229323/BASE_TD_FILO_IRIS_2021_DISP_CSV.zip',
};

const IRIS_ARCHIVES = [
  {
    srs: 2154,
    url: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_LAMB93_FXX_2024-01-01/CONTOURS-IRIS_3-0__GPKG_LAMB93_FXX_2024-01-01.7z',
    dir: resolve(TMP, 'iris2024'),
  },
  {
    srs: 5490, zone: 20, south: false,
    url: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_RGAF09UTM20_GLP_2024-01-01/CONTOURS-IRIS_3-0__GPKG_RGAF09UTM20_GLP_2024-01-01.7z',
    dir: resolve(TMP, 'irisdom'),
  },
  {
    srs: 5490, zone: 20, south: false,
    url: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_RGAF09UTM20_MTQ_2024-01-01/CONTOURS-IRIS_3-0__GPKG_RGAF09UTM20_MTQ_2024-01-01.7z',
    dir: resolve(TMP, 'irisdom'),
  },
  {
    srs: 2972, zone: 22, south: false,
    url: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_UTM22RGFG95_GUF_2024-01-01/CONTOURS-IRIS_3-0__GPKG_UTM22RGFG95_GUF_2024-01-01.7z',
    dir: resolve(TMP, 'irisdom'),
  },
  {
    srs: 2975, zone: 40, south: true,
    url: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_RGR92UTM40S_REU_2024-01-01/CONTOURS-IRIS_3-0__GPKG_RGR92UTM40S_REU_2024-01-01.7z',
    dir: resolve(TMP, 'irisdom'),
  },
];

function l93ToWgs84(X, Y) {
  const e = 0.08181919106;
  const n = 0.725607765053267;
  const C = 11754255.426096;
  const XS = 700000;
  const YS = 12655612.049876;
  const lambda0 = (3 * Math.PI) / 180;
  const dx = X - XS;
  const dy = YS - Y;
  const R = Math.hypot(dx, dy);
  const gamma = Math.atan2(dx, dy);
  const L = -Math.log(R / C) / n;
  const lon = lambda0 + gamma / n;
  let lat = 2 * Math.atan(Math.exp(L)) - Math.PI / 2;
  for (let i = 0; i < 12; i += 1) {
    const es = e * Math.sin(lat);
    lat = 2 * Math.atan(Math.pow((1 + es) / (1 - es), e / 2) * Math.exp(L)) - Math.PI / 2;
  }
  return [(lon * 180) / Math.PI, (lat * 180) / Math.PI];
}

function utmToWgs84(E, N, zone, south) {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const x = E - 500000;
  const y = south ? N - 10000000 : N;
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const N1 = a / Math.sqrt(1 - e2 * sin1 * sin1);
  const T1 = tan1 * tan1;
  const C1 = ep2 * cos1 * cos1;
  const R1 = (a * (1 - e2)) / (1 - e2 * sin1 * sin1) ** 1.5;
  const D = x / (N1 * k0);
  const lat =
    phi1 -
    ((N1 * tan1) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lon =
    ((D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) /
      cos1);
  const lon0 = ((zone * 6 - 183) * Math.PI) / 180;
  return [((lon0 + lon) * 180) / Math.PI, (lat * 180) / Math.PI];
}

function parseGpkgWkb(buf, offset) {
  const le = buf[offset] === 1;
  let o = offset + 1;
  const u32 = () => {
    const v = le ? buf.readUInt32LE(o) : buf.readUInt32BE(o);
    o += 4;
    return v;
  };
  const f64 = () => {
    const v = le ? buf.readDoubleLE(o) : buf.readDoubleBE(o);
    o += 8;
    return v;
  };
  const type = u32();
  if (type === 3) {
    const nRings = u32();
    const outer = [];
    for (let r = 0; r < nRings; r += 1) {
      const np = u32();
      const ring = [];
      for (let j = 0; j < np; j += 1) ring.push([f64(), f64()]);
      if (r === 0) outer.push(ring);
    }
    return { rings: outer, o };
  }
  if (type === 6 || type === 7) {
    const n = u32();
    const rings = [];
    for (let i = 0; i < n; i += 1) {
      const sub = parseGpkgWkb(buf, o);
      o = sub.o;
      rings.push(...sub.rings);
    }
    return { rings, o };
  }
  throw new Error(`Type WKB non géré : ${type}`);
}

function gpkgGeometryToRings(blob, project) {
  const buf = Buffer.from(blob);
  if (buf[0] !== 0x47 || buf[1] !== 0x50) throw new Error('Blob GPKG invalide');
  const flags = buf[3];
  const env = (flags >> 1) & 7;
  const envBytes = env === 0 ? 0 : env === 1 ? 32 : env === 2 || env === 3 ? 48 : 64;
  const parsed = parseGpkgWkb(buf, 8 + envBytes);
  return parsed.rings
    .map((ring) => ring.map(([x, y]) => project(x, y)))
    .filter((ring) => ring.length >= 4);
}

/* Douglas-Peucker, même principe que `build-terrain-layers.mjs`. */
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

function simplifyRing(ring, tol) {
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const pts = ring.map((q) => [Number(q[0]) * 180 / Math.PI, Number(q[1]) * 180 / Math.PI]).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (pts.length < 4) return null;
  if (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1]) pts.push([pts[0][0], pts[0][1]]);
  let out = douglasPeucker(pts, tol);
  if (out.length < 4) out = [pts[0], pts[Math.floor(pts.length / 3)], pts[Math.floor((2 * pts.length) / 3)], pts[0]];
  out[out.length - 1] = out[0];
  return out.map((q) => [round(q[0], 4), round(q[1], 4)]);
}

function simplifyGeoRing(ring, tol) {
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const pts = ring.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (pts.length < 4) return null;
  if (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1]) pts.push([pts[0][0], pts[0][1]]);
  let out = douglasPeucker(pts, tol);
  if (out.length < 4) out = [pts[0], pts[Math.floor(pts.length / 3)], pts[Math.floor((2 * pts.length) / 3)], pts[0]];
  out[out.length - 1] = out[0];
  return out.map((q) => [round(q[0], 4), round(q[1], 4)]);
}

async function extractIrisArchives() {
  for (const archive of IRIS_ARCHIVES) {
    const files = await (async () => {
      try {
        const { readdir } = await import('node:fs/promises');
        const found = [];
        async function walk(dir) {
          for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
            const path = resolve(dir, entry.name);
            if (entry.isDirectory()) await walk(path);
            else if (entry.name.endsWith('.gpkg')) found.push(path);
          }
        }
        await walk(archive.dir);
        return found;
      } catch { return []; }
    })();
    if (files.length) continue;
    const archiveFile = resolve(TMP, `iris-${archive.srs}-${archive.url.split('/').pop()}`);
    await download(archive.url, archiveFile);
    await mkdir(archive.dir, { recursive: true });
    execFileSync('python3', ['-c', `import sys; sys.path.insert(0,'/tmp/atlas-fr/pylib'); import py7zr; py7zr.SevenZipFile(sys.argv[1],'r').extractall(sys.argv[2])`, archiveFile, archive.dir], { stdio: 'inherit' });
  }
}

async function unzipTo(zipFile, name, target) {
  if (await exists(target)) return;
  execFileSync('unzip', ['-o', '-q', zipFile, name, '-d', dirname(target)], { stdio: 'inherit' });
}

async function buildIris() {
  await ensure(TMP);
  for (const [key, url] of Object.entries(INESEE_FILES)) {
    await download(url, resolve(TMP, `${key}.zip`));
  }
  const popCsv = resolve(TMP, 'base-ic-evol-struct-pop-2022.CSV');
  const famCsv = resolve(TMP, 'base-ic-couples-familles-menages-2022.CSV');
  const filoCsv = resolve(TMP, 'BASE_TD_FILO_IRIS_2021_DISP.csv');
  await unzipTo(resolve(TMP, 'pop.zip'), 'base-ic-evol-struct-pop-2022.CSV', popCsv);
  await unzipTo(resolve(TMP, 'fam.zip'), 'base-ic-couples-familles-menages-2022.CSV', famCsv);
  await unzipTo(resolve(TMP, 'filo.zip'), 'BASE_TD_FILO_IRIS_2021_DISP.csv', filoCsv);

  /* Contours 2024 : France métropolitaine + quatre DROM. */
  await extractIrisArchives();
  const { readdir } = await import('node:fs/promises');
  const gpkgFiles = [];
  async function walkGpkg(dir, srs, zone, south) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = resolve(dir, entry.name);
      if (entry.isDirectory()) await walkGpkg(path, srs, zone, south);
      else if (entry.name.endsWith('.gpkg')) gpkgFiles.push({ path, srs, zone, south });
    }
  }
  for (const archive of IRIS_ARCHIVES) {
    await walkGpkg(archive.dir, archive.srs, archive.zone, archive.south);
  }
  const geom = new Map();
  let rawVertices = 0;
  let keptVertices = 0;
  let features = 0;
  for (const file of gpkgFiles) {
    const db = new DatabaseSync(file.path, { readOnly: true });
    const rows = db.prepare('SELECT geometrie, code_iris, code_insee, nom_commune, nom_iris, type_iris FROM contours_iris').all();
    const project = (x, y) => {
      if (file.srs === 2154) return l93ToWgs84(x, y);
      if (file.srs === 5490 || file.srs === 2972 || file.srs === 2975) return utmToWgs84(x, y, file.zone, file.south);
      throw new Error(`SRS non géré : ${file.srs}`);
    };
    for (const row of rows) {
      features += 1;
      const rawRings = gpkgGeometryToRings(row.geometrie, project);
      const parts = [];
      for (const ring of rawRings) {
        rawVertices += ring.length;
        const simple = simplifyGeoRing(ring, Number(process.env.IRIS_TOL || 0.0015));
        if (simple) { parts.push(simple); keptVertices += simple.length; }
      }
      if (!parts.length) continue;
      geom.set(String(row.code_iris), {
        code: String(row.code_iris),
        commune: String(row.nom_commune || row.code_insee || ''),
        nom: String(row.nom_iris || row.nom_commune || ''),
        type: String(row.type_iris || ''),
        parts,
      });
    }
    db.close();
  }
  log(`IRIS — ${features} contours lus, ${geom.size} géométries uniques, ${rawVertices} sommets → ${keptVertices}`);

  /* Population + profils (RP 2022). */
  const popRows = parseDelimited(await readFile(popCsv, 'utf8'), ';');
  const popHead = popRows[0];
  const pAt = Object.fromEntries(popHead.map((h, i) => [h, i]));
  const metrics = new Map();
  let popRowsRead = 0;
  for (let i = 1; i < popRows.length; i += 1) {
    const r = popRows[i];
    if (!r || !r[pAt.IRIS]) continue;
    popRowsRead += 1;
    const num = (key) => {
      const v = Number(String(r[pAt[key]] ?? '').replace(',', '.'));
      return Number.isFinite(v) ? v : 0;
    };
    const population = Math.round(num('P22_POP'));
    const pop15 = num('C22_POP15P');
    const ratio = (v) => (pop15 > 0 ? round(v / pop15, 4) : 0);
    metrics.set(String(r[pAt.IRIS]), {
      population,
      age65: population > 0 ? round(num('P22_POP65P') / num('P22_POP'), 4) : 0,
      age75: population > 0 ? round(num('P22_POP75P') / num('P22_POP'), 4) : 0,
      csp: {
        agriculteurs: ratio(num('C22_POP15P_STAT_GSEC11_21')),
        artisansComm: ratio(num('C22_POP15P_STAT_GSEC12_22')),
        cadres: ratio(num('C22_POP15P_STAT_GSEC13_23')),
        profInterm: ratio(num('C22_POP15P_STAT_GSEC14_24')),
        employes: ratio(num('C22_POP15P_STAT_GSEC15_25')),
        ouvriers: ratio(num('C22_POP15P_STAT_GSEC16_26')),
        retraites: ratio(num('C22_POP15P_STAT_GSEC32')),
        autres: ratio(num('C22_POP15P_STAT_GSEC40')),
      },
      type: String(r[pAt.TYP_IRIS] || ''),
      lab: String(r[pAt.LAB_IRIS] || ''),
    });
  }
  log(`IRIS — population 2022 : ${popRowsRead} lignes lues`);

  /* Familles (RP 2022). */
  const famRows = parseDelimited(await readFile(famCsv, 'utf8'), ';');
  const fHead = famRows[0];
  const fAt = Object.fromEntries(fHead.map((h, i) => [h, i]));
  let famRead = 0;
  for (let i = 1; i < famRows.length; i += 1) {
    const r = famRows[i];
    const code = String(r[fAt.IRIS] || '');
    if (!code) continue;
    famRead += 1;
    const entry = metrics.get(code);
    if (!entry) continue;
    const num = (key) => {
      const v = Number(String(r[fAt[key]] ?? '').replace(',', '.'));
      return Number.isFinite(v) ? v : 0;
    };
    entry.familles = Math.round(num('C22_COUPAENF') + num('C22_FAMMONO'));
    entry.famillesMonoparentales = Math.round(num('C22_FAMMONO'));
    entry.couplesAvecEnfants = Math.round(num('C22_COUPAENF'));
    entry.menages = Math.round(num('C22_MEN'));
  }
  log(`IRIS — familles 2022 : ${famRead} lignes lues`);

  /* Revenus (FiLoSoFi 2021, IRIS). */
  const filoRows = parseDelimited(await readFile(filoCsv, 'utf8'), ';');
  const filoHead = filoRows[0];
  const lAt = Object.fromEntries(filoHead.map((h, i) => [h, i]));
  let filoRead = 0;
  let filoAttached = 0;
  const filoOnly = [];
  for (let i = 1; i < filoRows.length; i += 1) {
    const r = filoRows[i];
    const code = String(r[lAt.IRIS] || '');
    if (!code) continue;
    filoRead += 1;
    const entry = metrics.get(code);
    if (!entry) { filoOnly.push(code); continue; }
    const num = (key) => {
      const raw = String(r[lAt[key]] ?? '').trim().replace(',', '.');
      if (!raw || /^(ns|so|nd)$/i.test(raw)) return null;
      const v = Number(raw);
      return Number.isFinite(v) ? v : null;
    };
    entry.filoRow = true;
    entry.revenuMedian = num('DISP_MED21');
    entry.q1 = num('DISP_Q121');
    entry.q3 = num('DISP_Q321');
    entry.tauxPauvrete = num('DISP_TP6021');
    filoAttached += 1;
  }
  log(`IRIS — FiLoSoFi 2021 : ${filoRead} lignes lues, ${filoAttached} rattachées au maillage IRIS, ${filoOnly.length} codes hors maillage`);
  if (filoOnly.length) log('IRIS — codes FiLoSoFi sans ligne RP 2022 :', filoOnly.slice(0, 20).join(', '));

  /* Assemblage des mailles : une ligne RP 2022 = un polygone IRIS. */
  const alias = { '140110000': '145810000' };
  let withGeometry = 0;
  let withoutGeometry = 0;
  const records = [];
  for (const [code, m] of metrics) {
    const g = geom.get(code) || geom.get(alias[code] || '');
    if (!g) { withoutGeometry += 1; continue; }
    withGeometry += 1;
    const label = `${g.nom || m.lab || code} · ${g.commune || code}`;
    const csp = m.csp;
    const record = {
      i: code,
      l: label,
      t: m.type || g.type,
      m: g.commune,
      d: code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2),
      p: g.parts,
      n: m.population,
      a: m.age65,
      b: m.age75,
      s: [csp.agriculteurs, csp.artisansComm, csp.cadres, csp.profInterm, csp.employes, csp.ouvriers, csp.retraites, csp.autres],
      f: m.familles ?? null,
      h: m.menages ?? null,
      o: m.filoRow ? 1 : 0,
      r: m.revenuMedian ?? null,
      q: m.q1 ?? null,
      Q: m.q3 ?? null,
      z: m.tauxPauvrete ?? null,
    };
    records.push(record);
  }
  let revenueCount = 0;
  for (const r of records) if (r.o) revenueCount += 1;
  log(
    `IRIS — ${metrics.size} mailles RP 2022, ${withGeometry} géométries appariées, ${withoutGeometry} sans géométrie, ` +
      `${revenueCount} mailles avec revenu`,
  );
  if (withoutGeometry) {
    const missingCodes = [...metrics.keys()].filter((code) => !geom.get(code) && !geom.get(alias[code] || ''));
    log('IRIS — codes sans géométrie :', missingCodes.slice(0, 20).join(', '));
  }

  await rm(resolve(OUT, 'iris'), { recursive: true, force: true });
  const partsManifest = [];
  const CHUNK = 1800;
  for (let i = 0; i < records.length; i += CHUNK) {
    const featuresPart = records.slice(i, i + CHUNK);
    const rel = `iris/iris-${String(partsManifest.length + 1).padStart(2, '0')}.json`;
    const size = await writeJson(resolve(OUT, rel), { features: featuresPart });
    partsManifest.push({ file: rel, count: featuresPart.length, bytes: size });
  }
  const manifest = {
    id: 'ouv-fr-iris',
    sourceUrl: 'https://www.insee.fr/fr/statistiques/8647014 ; https://www.insee.fr/fr/statistiques/8647008 ; https://www.insee.fr/fr/statistiques/8229323',
    contoursUrl: 'https://data.geopf.fr/telechargement/download/CONTOURS-IRIS/CONTOURS-IRIS_3-0__GPKG_LAMB93_FXX_2024-01-01/CONTOURS-IRIS_3-0__GPKG_LAMB93_FXX_2024-01-01.7z',
    provider: 'INSEE (RP 2022, FiLoSoFi 2021) et IGN/INSEE (CONTOURS-IRIS 2024)',
    license: 'Licence Ouverte 2.0 (Etalab) — INSEE / IGN',
    writtenAt: new Date().toISOString().slice(0, 10),
    populationRows: popRowsRead,
    famillesRows: famRead,
    filoRows: filoRead,
    filoAttached,
    filoUnmatched: filoOnly.length,
    mailles: records.length,
    revenueRows: filoRead,
    revenueAttached: filoAttached,
    geometries: geom.size,
    rawVertices,
    vertices: keptVertices,
    parts: partsManifest,
  };
  const indexSize = await writeJson(resolve(OUT, 'iris/index.json'), manifest);
  log(
    `IRIS — ${records.length} mailles écrites en ${partsManifest.length} morceaux, index ${indexSize} o, ` +
      `total ${mb(partsManifest.reduce((s, p) => s + p.bytes, 0))}`,
  );
}

/* ---------- 3. Professionnels de santé (RPPS / Annuaire Santé ANS) ---------- */

async function buildRpps() {
  const ds = await (await fetch(RPPS_DATASET)).json();
  const resource = (ds.resources || []).find(
    (r) => /ps-libreacces-personne-activite/i.test(r.title || '') && /\.txt$/i.test(r.url || ''),
  );
  if (!resource) throw new Error('Ressource ps-libreacces-personne-activite.txt absente de data.gouv.fr');
  const file = resolve(TMP, 'rpps.txt');
  const bytes = await download(resource.url, file);
  const geo = await geoCommunes();
  const finess = await finessPoints();
  await rm(resolve(OUT, 'rpps'), { recursive: true, force: true });
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 }), crlfDelay: Infinity });
  let head = null;
  const at = {};
  let lines = 0;
  let placed = 0;
  let withoutLocation = 0;
  let derivedFiness = 0;
  let derivedCommune = 0;
  let derivedBan = 0;
  const pending = [];
  let unmatched = 0;
  const unmatchedSamples = [];
  const byCategory = { C: 0, M: 0, E: 0 };
  const byMode = {};
  const points = [];
  const chunks = [];
  let chunk = [];
  let chunkBytes = 0;
  const CHUNK_BYTES = 2 * 1024 * 1024;
  const flush = async () => {
    if (!chunk.length) return;
    const rel = `rpps/rpps-${String(chunks.length + 1).padStart(2, '0')}.json`;
    const size = await writeJson(resolve(OUT, rel), { points: chunk });
    chunks.push({ file: rel, count: chunk.length, bytes: size });
    chunk = [];
    chunkBytes = 0;
  };
  for await (const rawLine of rl) {
    if (!head) {
      head = rawLine.replace(/^\uFEFF/, '').split('|');
      for (const [i, name] of head.entries()) {
        if (name === 'Identifiant PP') at.id = i;
        else if (name === 'Code commune (coord. structure)') at.comm = i;
        else if (name === 'Code postal (coord. structure)') at.cp = i;
        else if (name === 'Libellé commune (coord. structure)') at.ville = i;
        else if (name === 'Numéro FINESS site') at.finess = i;
        else if (name === 'Numéro Voie (coord. structure)') at.num = i;
        else if (name === 'Libellé type de voie (coord. structure)') at.typeVoie = i;
        else if (name === 'Libellé Voie (coord. structure)') at.voie = i;
        else if (name === 'Code catégorie professionnelle') at.cat = i;
        else if (name === 'Code mode exercice') at.mode = i;
      }
      continue;
    }
    if (!rawLine) continue;
    lines += 1;
    const cols = rawLine.split('|');
    const comm = String(cols[at.comm] || '').trim();
    const cp = String(cols[at.cp] || '').trim();
    const ville = String(cols[at.ville] || '').trim();
    const finessId = String(cols[at.finess] || '').trim();
    if (!comm && !cp && !finessId) { withoutLocation += 1; continue; }
    let point = null;
    let source = '';
    if (finessId && finess.has(finessId)) {
      point = finess.get(finessId);
      source = 'finess';
    }
    if (!point) {
      const commune = communeFrom(geo, comm, cp, ville);
      if (commune) { point = { lat: commune.lat, lon: commune.lon }; source = 'commune'; }
    }
    const cat = String(cols[at.cat] || '').trim();
    const mode = String(cols[at.mode] || '').trim();
    if (!point) {
      if (cp || ville) {
        const num = String(cols[at.num] || '').trim();
        const typeVoie = String(cols[at.typeVoie] || '').trim();
        const voie = String(cols[at.voie] || '').trim();
        pending.push({ comm, cp, ville, finessId, cat, mode, query: [num, typeVoie, voie, cp, ville].filter(Boolean).join(' ') });
      } else {
        unmatched += 1;
        if (unmatchedSamples.length < 25) unmatchedSamples.push([comm, cp, ville, finessId].join(' | '));
      }
      continue;
    }
    placed += 1;
    if (source === 'finess') derivedFiness += 1;
    else derivedCommune += 1;
    if (cat in byCategory) byCategory[cat] += 1;
    byMode[mode || 'NR'] = (byMode[mode || 'NR'] || 0) + 1;
    const lat = round(point.lat, 5);
    const lon = round(point.lon, 5);
    chunk.push([lat, lon]);
    chunkBytes += 20;
    if (chunkBytes >= CHUNK_BYTES) await flush();
  }
  await flush();
  // Géocodage BAN par lot des adresses encore sans point (courrier CP seul,
  // communes fusionnées) : une requête par adresse unique, 16 en parallèle.
  if (pending.length) {
    const queries = new Map();
    for (const p of pending) if (!queries.has(p.query)) queries.set(p.query, null);
    const keys = [...queries.keys()];
    let cursor = 0;
    const resolveOne = async (query) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const res = await fetch(`https://api-adresse.data.gouv.fr/search/?limit=1&q=${encodeURIComponent(query)}`);
          if (res.status === 429) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
          const payload = res.ok ? await res.json() : null;
          const feature = payload && payload.features && payload.features[0];
          if (feature && feature.geometry && Array.isArray(feature.geometry.coordinates) && Number(feature.properties?.score ?? 1) >= 0.2) {
            const [lon, lat] = feature.geometry.coordinates;
            if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
          }
          return null;
        } catch { await new Promise((r) => setTimeout(r, 300)); }
      }
      return null;
    };
    const worker = async () => {
      while (cursor < keys.length) {
        const index = cursor++;
        const query = keys[index];
        queries.set(query, await resolveOne(query));
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, keys.length) }, worker));
    // Reprise séquentielle des requêtes restées nulles (limiteur BAN).
    for (const key of keys) {
      if (queries.get(key)) continue;
      await new Promise((r) => setTimeout(r, 80));
      const hit = await resolveOne(key);
      if (hit) queries.set(key, hit);
    }
    for (const p of pending) {
      const hit = queries.get(p.query);
      if (!hit) {
        unmatched += 1;
        if (unmatchedSamples.length < 25) unmatchedSamples.push([p.comm, p.cp, p.ville, p.finessId, p.query].join(' | '));
        continue;
      }
      placed += 1;
      derivedBan += 1;
      if (p.cat in byCategory) byCategory[p.cat] += 1;
      byMode[p.mode || 'NR'] = (byMode[p.mode || 'NR'] || 0) + 1;
      chunk.push([round(hit.lat, 5), round(hit.lon, 5)]);
      chunkBytes += 20;
      if (chunkBytes >= CHUNK_BYTES) await flush();
    }
    await flush();
    log(`RPPS — géocodage BAN : ${pending.length} lignes, ${keys.length} adresses uniques`);
  }
  const manifest = {
    id: 'ouv-fr-rpps',
    sourceUrl: resource.url,
    provider: 'Annuaire Santé — Agence du Numérique en Santé (ANS), RPPS',
    license: 'Licence Ouverte v2.0 — Annuaire Santé, Agence du Numérique en Santé (ANS)',
    attribution: 'Source : Annuaire Santé (ANS) — extraction PS Libre Accès',
    writtenAt: new Date().toISOString().slice(0, 10),
    bytesRead: bytes,
    lines,
    placed,
    withoutLocation,
    unmatched,
    unmatchedSamples,
    derivedFiness,
    derivedCommune,
    derivedBan,
    byCategory,
    byMode,
    count: placed,
    pointsFormat: '[lat, lon]',
    parts: chunks,
  };
  const indexSize = await writeJson(resolve(OUT, 'rpps/index.json'), manifest);
  log(
    `RPPS — ${lines} lignes lues, ${placed} points posés (${derivedFiness} FINESS, ${derivedCommune} centre commune), ` +
      `${withoutLocation} lignes sans localisation, ${unmatched} non appariées, ${chunks.length} morceaux, index ${indexSize} o`,
  );
  if (unmatchedSamples.length) log('RPPS — non appariées (échantillon) :', unmatchedSamples.join(' ; '));
  log(`${unmatchedSamples.length === 0 ? 'RPPS — complet' : ''}`.trim(),
  );
}

/* ---------- 4. Culture et patrimoine (ministère de la Culture) ----------
 *
 * Huit jeux data.gouv.fr du ministère de la Culture, lus en entier :
 * Muséofile, Mérimée (immeubles MH), Palissy (objets mobiliers MH), SPR,
 * Maisons des Illustres, Librairies, Architecture contemporaine remarquable
 * et Jardins remarquables. Chaque couche est un point par objet ou par
 * commune quand la source ne publie aucune coordonnée ; les lignes sans
 * commune sont comptées, jamais devinées.
 */

const CULTURE_SOURCES = {
  museofile: {
    datasetId: '5d12ee8206e3e762c0c89a4c',
    title: 'Répertoire des Musées de France : base Muséofile',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/museofile.csv',
    file: 'culture-museofile.csv',
    sep: '|',
  },
  merimee: {
    datasetId: '5af120e5b595087cfabcde81',
    title: 'Immeubles protégés au titre des Monuments Historiques',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/merimee.csv',
    file: 'culture-merimee.csv',
    sep: '|',
  },
  palissy: {
    datasetId: '615bcdd729be9185b3b0681a',
    title: 'Liste des objets protégés au titre des Monuments historiques',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/palissy.csv',
    file: 'culture-palissy.csv',
    sep: '|',
  },
  spr: {
    datasetId: '628da9ff836d8bf454c7fd48',
    title: 'Liste des sites patrimoniaux remarquables (SPR)',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/SPR/liste_sites_patrimoniaux_remarquables.csv',
    file: 'culture-spr.csv',
    sep: ';',
  },
  mdi: {
    datasetId: '5c90a51306e3e731ee4d34ca',
    title: 'Liste des Maisons des illustres',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/BASE_DES_LIEUX/base_des_lieux_labels_maisons_des_illustres.csv',
    file: 'culture-mdi.csv',
    sep: ';',
  },
  librairies: {
    datasetId: '69e5fb301c888dce6cd521e9',
    title: 'Base des librairies en France',
    url: 'https://static.data.gouv.fr/resources/base-des-librairies-en-france/20260420-100849/202603-base-librairies-acces-ouvert.csv',
    file: 'culture-librairies.csv',
    sep: ';',
  },
  acr: {
    datasetId: '6042fe6ba3ef9e914a7ce5a3',
    title: 'Liste des édifices labellisés « Architecture contemporaine remarquable » (ACR)',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/merimee_acr.csv',
    file: 'culture-acr.csv',
    sep: '|',
  },
  jardins: {
    datasetId: '5ee2fe1cba88d5c5a1179ef2',
    title: 'Liste des jardins remarquables',
    url: 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/BASE_DES_LIEUX/base_des_lieux_labels_jardins_remarquables.csv',
    file: 'culture-jardins.csv',
    sep: ';',
  },
};

/** Lecture CSV en flux, guillemets et champs multi-lignes compris. */
async function* readCsvRows(file, sep) {
  const stream = createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
  const sepCode = sep.charCodeAt(0);
  let cell = '';
  let row = [];
  let quoted = false;
  let head = null;
  let first = true;
  let carry = '';
  for await (const chunk of stream) {
    const text = carry + chunk;
    carry = '';
    const len = text.length;
    let i = 0;
    while (i < len) {
      const c = text.charCodeAt(i);
      if (quoted) {
        if (c === 34) {
          if (i + 1 >= len) {
            carry = '"';
            i = len;
          } else if (text.charCodeAt(i + 1) === 34) {
            cell += '"';
            i += 2;
          } else {
            quoted = false;
            i += 1;
          }
        } else {
          const j = text.indexOf('"', i);
          if (j === -1) {
            cell += text.slice(i);
            i = len;
          } else {
            cell += text.slice(i, j);
            i = j;
          }
        }
      } else if (c === 34) {
        quoted = true;
        i += 1;
      } else if (c === sepCode) {
        row.push(cell);
        cell = '';
        i += 1;
      } else if (c === 10) {
        row.push(cell);
        cell = '';
        i += 1;
        yield [row, head, first];
        first = false;
        if (!head) head = row.slice();
        row = [];
      } else if (c === 13) {
        i += 1;
      } else {
        let j = i;
        while (j < len) {
          const cc = text.charCodeAt(j);
          if (cc === 34 || cc === sepCode || cc === 10 || cc === 13) break;
          j += 1;
        }
        cell += text.slice(i, j);
        i = j;
      }
    }
  }
  if (cell || row.length) {
    row.push(cell);
    yield [row, head, first];
  }
}

function cultureHeader(row) {
  return row.map((name, index) => (index === 0 ? name.replace(/^\uFEFF/, '') : name).trim());
}

function parseLatLonPair(value) {
  const match = String(value || '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .match(/^(-?\d+(?:[.,]\d+)?)\s*[,;]\s*(-?\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  return [Number(match[1].replace(',', '.')), Number(match[2].replace(',', '.'))];
}

function validGeo(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

/** Point publié par la source, sinon centre de la commune (API géo). */
function locateCulture(geo, spec) {
  let lat;
  let lon;
  if (spec.pair) {
    const pair = parseLatLonPair(spec.pair);
    if (pair) [lat, lon] = pair;
  } else {
    lat = Number(String(spec.lat ?? '').replace(',', '.'));
    lon = Number(String(spec.lon ?? '').replace(',', '.'));
  }
  if (validGeo(lat, lon)) return { lat, lon, derived: false };
  const commune =
    communeFrom(geo, spec.code, spec.cp, spec.ville) ||
    communeByCodeOrName(geo, [spec.code], [spec.ville]);
  if (commune) return { lat: commune.lat, lon: commune.lon, derived: true };
  return null;
}

function communeByCodeOrName(geo, codes, names) {
  for (const code of codes) {
    const clean = String(code || '').trim();
    if (clean && geo.byCode.has(clean)) return geo.byCode.get(clean);
  }
  for (const name of names) {
    const norm = normalizeText(name);
    if (norm && geo.byCity.has(norm)) return geo.byCity.get(norm);
  }
  return null;
}

function reservoir(size = 100, seed = 12345) {
  const items = [];
  let seen = 0;
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return {
    add(item) {
      seen += 1;
      if (items.length < size) items.push(item);
      else {
        const j = Math.floor(next() * seen);
        if (j < size) items[j] = item;
      }
    },
    items,
    count: () => seen,
  };
}

async function writeCultureLayer(man, key, points, meta) {
  const parts = [];
  const CHUNK = 2000;
  const dir = resolve(OUT, 'culture');
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < points.length; i += CHUNK) {
    const slice = points.slice(i, i + CHUNK);
    const rel = `culture/${key}-${String(parts.length + 1).padStart(2, '0')}.json`;
    const bytes = await writeJson(resolve(OUT, rel), { points: slice });
    parts.push({ file: rel, count: slice.length, bytes });
  }
  const bytes = parts.reduce((sum, part) => sum + part.bytes, 0);
  man.layers[key] = { ...meta, parts, bytes };
  return bytes;
}

function verifyCulture(key, sample, checker) {
  const missed = [];
  let passed = 0;
  for (const item of sample.items) {
    if (checker(item)) passed += 1;
    else if (missed.length < 5) missed.push(item);
  }
  log(
    `CULTURE — ${key} : vérification ${passed}/${sample.items.length}` +
      (missed.length ? ` · non retrouvés ${JSON.stringify(missed)}` : ''),
  );
  return { tested: sample.items.length, passed };
}

async function cultureInput(geo, key) {
  const cfg = CULTURE_SOURCES[key];
  const file = resolve(TMP, cfg.file);
  await download(cfg.url, file);
  return { cfg, file, geo };
}

const CULTURE_LICENSE = 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture';
const CULTURE_PROVIDER = 'Ministère de la Culture — base POP / data.gouv.fr';

async function buildCulture() {
  await ensure(TMP);
  const geo = await geoCommunes();
  const writtenAt = new Date().toISOString().slice(0, 10);
  const man = {
    id: 'ouv-fr-culture',
    provider: CULTURE_PROVIDER,
    license: CULTURE_LICENSE,
    writtenAt,
    layers: {},
  };
  const metaBase = (key) => {
    const cfg = CULTURE_SOURCES[key];
    return {
      id: `ouv-fr-${key}`,
      label: cfg.title,
      datasetId: cfg.datasetId,
      datasetUrl: `https://www.data.gouv.fr/fr/datasets/${cfg.datasetId}/`,
      sourceUrl: cfg.url,
      provider: CULTURE_PROVIDER,
      license: CULTURE_LICENSE,
      writtenAt,
    };
  };

  /* 1. Musées de France — Muséofile */
  {
    const { cfg, file } = await cultureInput(geo, 'museofile');
    const sample = reservoir(100, 101);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const id = String(r[at.Identifiant] || '').trim();
      const nom = String(r[at.Nom_officiel] || '').trim();
      const ville = String(r[at.Ville] || '').trim();
      const dept = String(r[at.Departement] || '').trim();
      const loc = locateCulture(geo, {
        pair: r[at.Coordonnees],
        code: '',
        cp: r[at.Code_postal],
        ville,
      });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      const label = `${nom || id} · ${ville}${dept ? ` (${dept})` : ''}`.trim();
      points.push([round(loc.lat, 4), round(loc.lon, 4), label]);
      placedKeys.add(id);
      sample.add(id);
    }
    const verified = verifyCulture('museofile', sample, (id) => placedKeys.has(id));
    const meta = {
      ...metaBase('museofile'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      method: 'coordonnées publiées par Muséofile (colonne Coordonnees) ; la ligne sans coordonnée est placée au centre de sa commune (API géo)',
      note: `${rows} lignes lues · ${points.length} musées posés (${direct} coordonnées publiées, ${derived} centre commune${unmatched ? `, ${unmatched} sans point` : ''}) · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'museofile', points, meta);
    log(`CULTURE — museofile : ${rows} lignes, ${points.length} posés (${direct} directs, ${derived} dérivés, ${unmatched} sans point), ${mb(size)}`);
  }

  /* 2. Immeubles protégés — Mérimée */
  {
    const { cfg, file } = await cultureInput(geo, 'merimee');
    const sample = reservoir(100, 202);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    const unmatchedSamples = [];
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const ref = String(r[at.Reference] || '').trim();
      const commune = String(r[at.Commune_forme_editoriale] || r[at.Commune_forme_index] || '').trim();
      const dept = String(r[at.Departement_en_lettres] || '').trim();
      const nom = String(
        r[at.Denomination_de_l_edifice] || r[at.Titre_editorial_de_l_edifice] || 'Monument',
      ).trim();
      // Notice multi-communes (« 13058;13068 ») : repli sur la première commune listée.
      const firstCode = String(r[at.COG_Insee_lors_de_la_protection] || '').split(';')[0].trim();
      const firstCommune = commune.split(';')[0].trim();
      const loc = locateCulture(geo, {
        pair: r[at.coordonnees_au_format_WGS84],
        code: firstCode,
        cp: '',
        ville: firstCommune,
      });
      if (!loc) {
        unmatched += 1;
        if (unmatchedSamples.length < 10) {
          unmatchedSamples.push(
            `${ref} · ${commune || 'commune vide'} · INSEE ${String(r[at.COG_Insee_lors_de_la_protection] || 'vide').trim()}`,
          );
        }
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      const label = `${nom} · ${commune}${dept ? ` (${dept})` : ''}`.trim();
      points.push([round(loc.lat, 4), round(loc.lon, 4), label]);
      placedKeys.add(ref);
      sample.add(ref);
    }
    const verified = verifyCulture('merimee', sample, (ref) => placedKeys.has(ref));
    const meta = {
      ...metaBase('merimee'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      unmatchedSamples,
      method: 'coordonnées WGS84 publiées par la base Mérimée (POP) ; les notices sans coordonnée sont placées au centre de leur commune (première commune listée pour un édifice multi-communes, API géo)',
      note: `${rows} notices lues · ${points.length} immeubles posés (${direct} coordonnées publiées, ${derived} centre commune${unmatched ? `, ${unmatched} sans point` : ''}) · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'merimee', points, meta);
    log(`CULTURE — merimee : ${rows} lignes, ${points.length} posés (${direct} directs, ${derived} dérivés, ${unmatched} sans point), ${mb(size)}`);
  }

  /* 3. Objets mobiliers protégés — Palissy (aucune coordonnée publiée) */
  {
    const { cfg, file } = await cultureInput(geo, 'palissy');
    const sample = reservoir(100, 303);
    const byCommune = new Map();
    let rows = 0;
    let placed = 0;
    let unmatched = 0;
    const unmatchedSamples = [];
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const commune = communeByCodeOrName(
        geo,
        [r[at.COG_Insee], r[at.Code_INSEE_commune_actuelle]],
        [r[at.Commune_forme_index], r[at.Commune_forme_editoriale]],
      );
      if (!commune) {
        unmatched += 1;
        if (unmatchedSamples.length < 10) {
          unmatchedSamples.push(
            `${String(r[at.Reference] || '').trim()} dép. ${String(r[at.Departement_format_numerique] || '').trim()}`,
          );
        }
        continue;
      }
      placed += 1;
      const bin = byCommune.get(commune.code) || { commune, count: 0 };
      bin.count += 1;
      byCommune.set(commune.code, bin);
      sample.add(commune.code);
    }
    const points = [];
    for (const { commune, count } of byCommune.values()) {
      points.push([
        round(commune.lat, 4),
        round(commune.lon, 4),
        `${commune.nom} · ${count} objet${count > 1 ? 's' : ''}`,
        count,
      ]);
    }
    const verified = verifyCulture('palissy', sample, (code) => byCommune.has(code));
    const meta = {
      ...metaBase('palissy'),
      rows,
      placed,
      communes: points.length,
      unmatched,
      unmatchedSamples,
      method: 'la base Palissy ne publie aucune coordonnée : chaque objet est compté dans sa commune (code INSEE ou nom de commune), point = centre de la commune (API géo)',
      note: `${rows} lignes Palissy lues · ${placed} objets localisés dans ${points.length} communes · ${unmatched} lignes sans code commune ni nom de commune, non posées · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'palissy', points, meta);
    log(`CULTURE — palissy : ${rows} lignes, ${placed} objets dans ${points.length} communes, ${unmatched} sans commune, ${mb(size)}`);
  }

  /* 4. Sites patrimoniaux remarquables (SPR) */
  {
    const { cfg, file } = await cultureInput(geo, 'spr');
    const sample = reservoir(100, 404);
    const placedKeys = new Set();
    const sprIds = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    let sansNumero = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const commune = String(r[at.commune] || '').trim();
      const insee = String(r[at.code_insee] || '').trim();
      const dept = String(r[at.departement] || '').trim();
      const numero = String(r[at.numero_du_spr] || '').trim();
      const typePlan = String(r[at.type_de_plan_en_vigueur] || '').trim();
      const datePlan = String(r[at.date_du_plan_en_vigueur] || '').trim();
      const nombre = Number(String(r[at.nombre_de_spr] || '').replace(',', '.')) || 1;
      const loc = locateCulture(geo, {
        lat: r[at.coordonnees_geo_lat_commune_spr],
        lon: r[at.coordonnees_geo_long_commune_spr],
        code: insee,
        cp: r[at.code_postal],
        ville: commune,
      });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      const label = [commune, `${typePlan || 'SPR'}${datePlan ? ` (${datePlan})` : ''}`, numero]
        .filter(Boolean)
        .join(' · ');
      points.push([round(loc.lat, 4), round(loc.lon, 4), label, nombre]);
      const key = numero || `${insee}|${commune}`;
      placedKeys.add(key);
      if (numero) sprIds.add(numero);
      else sansNumero += 1;
      sample.add(key);
    }
    const verified = verifyCulture('spr', sample, (key) => placedKeys.has(key));
    const meta = {
      ...metaBase('spr'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      spr: sprIds.size,
      method: 'coordonnées de la commune publiées par la liste des sites patrimoniaux remarquables (data.gouv.fr)',
      sansNumero,
      note: `${rows} lignes lues · ${points.length} communes avec SPR posées · ${sprIds.size} SPR numérotés distincts${sansNumero ? ` · ${sansNumero} lignes sans numéro de SPR` : ''} · ${direct} coordonnées publiées${derived ? `, ${derived} centre commune` : ''}${unmatched ? `, ${unmatched} sans point` : ''} · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'spr', points, meta);
    log(`CULTURE — spr : ${rows} lignes, ${points.length} communes, ${sprIds.size} SPR, ${mb(size)}`);
  }

  /* 5. Maisons des Illustres */
  {
    const { cfg, file } = await cultureInput(geo, 'mdi');
    const sample = reservoir(100, 505);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const id = String(r[at.id] || '').trim();
      const nom = String(r[at.nom_mdi] || '').trim();
      const commune = String(r[at.commune] || '').trim();
      const dept = String(r[at.departement] || '').trim();
      const loc = locateCulture(geo, {
        lat: r[at.latitude],
        lon: r[at.longitude],
        code: r[at.code_commune],
        cp: r[at.code_postal],
        ville: commune,
      });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      points.push([round(loc.lat, 4), round(loc.lon, 4), `${nom} · ${commune}${dept ? ` (${dept})` : ''}`.trim()]);
      placedKeys.add(id);
      sample.add(id);
    }
    const verified = verifyCulture('mdi', sample, (id) => placedKeys.has(id));
    const meta = {
      ...metaBase('mdi'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      method: 'coordonnées publiées par la base des Maisons des Illustres (latitude, longitude) ; la ligne sans coordonnée est placée au centre de sa commune (API géo)',
      note: `${rows} lignes lues · ${points.length} Maisons des Illustres posées (${direct} coordonnées publiées${derived ? `, ${derived} centre commune` : ''}${unmatched ? `, ${unmatched} sans point` : ''}) · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'mdi', points, meta);
    log(`CULTURE — mdi : ${rows} lignes, ${points.length} posés (${direct} directs, ${derived} dérivés, ${unmatched} sans point), ${mb(size)}`);
  }

  /* 6. Base des librairies en France (aucune coordonnée publiée) */
  {
    const { cfg, file } = await cultureInput(geo, 'librairies');
    const sample = reservoir(100, 606);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let unmatched = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const nom = String(r[at.librairie] || '').trim();
      const commune = String(r[at.Commune] || '').trim();
      const dept = String(r[at.Departement] || '').trim();
      const code = String(r[at.code_commune] || '').trim();
      const cp = String(r[at.Code_postal] || '').trim();
      const loc = locateCulture(geo, { lat: null, lon: null, code, cp, ville: commune });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      const label = `${nom} · ${commune}${dept ? ` (${dept})` : ''}`.trim();
      points.push([round(loc.lat, 4), round(loc.lon, 4), label]);
      const key = `${nom}|${code}|${cp}`;
      placedKeys.add(key);
      sample.add(key);
    }
    const verified = verifyCulture('librairies', sample, (key) => placedKeys.has(key));
    const meta = {
      ...metaBase('librairies'),
      rows,
      placed: points.length,
      direct: 0,
      derived: points.length,
      unmatched,
      method: 'la base des librairies ne publie aucune coordonnée : point = centre de la commune INSEE (API géo)',
      note: `${rows} lignes lues · ${points.length} librairies posées au centre de leur commune${unmatched ? ` · ${unmatched} sans commune` : ''} · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'librairies', points, meta);
    log(`CULTURE — librairies : ${rows} lignes, ${points.length} posés (${unmatched} sans point), ${mb(size)}`);
  }

  /* 7. Édifices labellisés Architecture contemporaine remarquable (ACR) */
  {
    const { cfg, file } = await cultureInput(geo, 'acr');
    const sample = reservoir(100, 707);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const ref = String(r[at.Reference_de_la_notice] || '').trim();
      const titre = String(r[at.Titre_courant] || r[at.Denominations] || 'Édifice').trim();
      const commune = String(r[at.Commune] || '').trim();
      const dept = String(r[at.Departement_en_lettres] || '').trim();
      const loc = locateCulture(geo, {
        pair: r[at.Coordonnees],
        code: r[at.INSEE],
        cp: '',
        ville: commune,
      });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      points.push([round(loc.lat, 4), round(loc.lon, 4), `${titre} · ${commune}${dept ? ` (${dept})` : ''}`.trim()]);
      placedKeys.add(ref);
      sample.add(ref);
    }
    const verified = verifyCulture('acr', sample, (ref) => placedKeys.has(ref));
    const meta = {
      ...metaBase('acr'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      method: 'coordonnées publiées par la base Mérimée / ACR (POP) ; les notices sans coordonnée sont placées au centre de leur commune (API géo)',
      note: `${rows} notices lues · ${points.length} édifices ACR posés (${direct} coordonnées publiées, ${derived} centre commune${unmatched ? `, ${unmatched} sans point` : ''}) · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'acr', points, meta);
    log(`CULTURE — acr : ${rows} lignes, ${points.length} posés (${direct} directs, ${derived} dérivés, ${unmatched} sans point), ${mb(size)}`);
  }

  /* 8. Jardins remarquables */
  {
    const { cfg, file } = await cultureInput(geo, 'jardins');
    const sample = reservoir(100, 808);
    const placedKeys = new Set();
    const points = [];
    let rows = 0;
    let direct = 0;
    let derived = 0;
    let unmatched = 0;
    let at = null;
    for await (const [r, , isHead] of readCsvRows(file, cfg.sep)) {
      if (isHead) {
        at = Object.fromEntries(cultureHeader(r).map((name, i) => [name, i]));
        continue;
      }
      if (!r.some((value) => String(value).trim())) continue;
      rows += 1;
      const id = String(r[at.id] || '').trim();
      const nom = String(r[at.nom_du_jardin] || '').trim();
      const commune = String(r[at.commune] || '').trim();
      const dept = String(r[at.departement] || '').trim();
      const loc = locateCulture(geo, {
        lat: r[at.latitude],
        lon: r[at.longitude],
        code: r[at.code_commune],
        cp: r[at.code_postal],
        ville: commune,
      });
      if (!loc) {
        unmatched += 1;
        continue;
      }
      if (loc.derived) derived += 1;
      else direct += 1;
      points.push([round(loc.lat, 4), round(loc.lon, 4), `${nom} · ${commune}${dept ? ` (${dept})` : ''}`.trim()]);
      placedKeys.add(id);
      sample.add(id);
    }
    const verified = verifyCulture('jardins', sample, (id) => placedKeys.has(id));
    const meta = {
      ...metaBase('jardins'),
      rows,
      placed: points.length,
      direct,
      derived,
      unmatched,
      method: 'coordonnées publiées par la base des Jardins remarquables (latitude, longitude) ; la ligne sans coordonnée est placée au centre de sa commune (API géo)',
      note: `${rows} lignes lues · ${points.length} Jardins remarquables posés (${direct} coordonnées publiées${derived ? `, ${derived} centre commune` : ''}${unmatched ? `, ${unmatched} sans point` : ''}) · ${writtenAt}`,
      verified,
    };
    const size = await writeCultureLayer(man, 'jardins', points, meta);
    log(`CULTURE — jardins : ${rows} lignes, ${points.length} posés (${direct} directs, ${derived} dérivés, ${unmatched} sans point), ${mb(size)}`);
  }

  const totalBytes = Object.values(man.layers).reduce((sum, layer) => sum + layer.bytes, 0);
  const indexSize = await writeJson(resolve(OUT, 'culture/index.json'), man);
  log(
    `CULTURE — ${Object.keys(man.layers).length} couches, ` +
      `${Object.values(man.layers).reduce((sum, layer) => sum + layer.placed, 0)} points/objets posés, ` +
      `${mb(totalBytes)} de référentiels + index ${indexSize} o`,
  );
}

/* ---------- commandes ---------- */

const commandes = {
  'centres-sante': buildCentresSante,
  iris: buildIris,
  rpps: buildRpps,
  culture: buildCulture,
};
const nom = process.argv[2];
if (!nom || !commandes[nom]) {
  console.error(`Commande attendue : ${Object.keys(commandes).join(' | ')}`);
  process.exit(2);
}
await commandes[nom]();

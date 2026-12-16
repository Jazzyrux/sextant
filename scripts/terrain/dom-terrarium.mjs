#!/usr/bin/env node
/**
 * dom-terrarium — relève et télécharge le relief des départements qui ne
 * figurent dans aucune zone du plan métropolitain (`scripts/terrain/zones.json`).
 *
 *   node scripts/terrain/dom-terrarium.mjs --out=.tiles-dom --report=.tiles-dom/rapport.json
 *
 * Aucun code ni aucune emprise n'est écrit dans ce fichier : la liste des
 * départements vient de `geo.api.gouv.fr/departements` (101 entrées), les
 * contours viennent du WFS ADMINEXPRESS, et un département est retenu quand
 * son emprise n'entre dans aucune zone déjà déclarée par le plan. Le plan
 * lui-même peut donc évoluer sans qu'on touche au code.
 *
 * Source des tuiles : `elevation-tiles-prod` Terrarium (tuiles PNG 256 × 256,
 * encodage Terrarium). Une tuile 404 ou non PNG est comptée et nommée dans le
 * rapport : jamais sautée en silence. La profondeur publiée est celle de la
 * métropole : z7 (large), z9 (repli), z11 (détail).
 */
import fs from 'node:fs';
import path from 'node:path';

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? '1'];
  }),
);
const PLAN = args.get('plan') || 'scripts/terrain/zones.json';
const OUT = args.get('out') || '.tiles-dom';
const REPORT = args.get('report') || path.join(OUT, 'rapport.json');
const PARALLELE = Math.max(1, Number(args.get('parallel') || 16));
const ZOOMS = [7, 9, 11];
const TUILE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const DEPTS = 'https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion';
const WFS =
  'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature' +
  '&typeName=ADMINEXPRESS-COG-CARTO.LATEST:departement&outputFormat=application/json' +
  '&srsName=EPSG:4326&propertyName=code_insee,nom_officiel,geometrie';

const RAD = Math.PI / 180;
const merY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / Math.PI) / 2;
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => Math.floor(merY(lat) * 2 ** z);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;

function bboxOfGeometry(geometry) {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const walk = (a) => {
    if (!Array.isArray(a)) return;
    if (typeof a[0] === 'number') {
      const lon = Number(a[0]), lat = Number(a[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      return;
    }
    for (const item of a) walk(item);
  };
  if (geometry && geometry.coordinates) walk(geometry.coordinates);
  if (!(maxLon > minLon && maxLat > minLat)) return null;
  return [minLon, minLat, maxLon, maxLat];
}

const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

const plan = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
const zones = (plan.zones || [])
  .filter((z) => Array.isArray(z.zooms) && z.zooms.length && Array.isArray(z.bbox) && z.bbox[2] > z.bbox[0] && z.bbox[3] > z.bbox[1])
  .map((z) => ({ bbox: z.bbox, name: z.name }));

process.stdout.write(`plan existant : ${zones.length} zone(s) · lecture des départements…\n`);
const deptList = await (await fetch(DEPTS)).json();
const wfs = await (await fetch(WFS)).json();
const geometries = new Map();
for (const f of wfs.features || []) {
  const code = String(f.properties?.code_insee || '');
  if (code) geometries.set(code, f);
}

const discovered = [];
for (const d of Array.isArray(deptList) ? deptList : []) {
  const code = String(d.code || '');
  const feature = geometries.get(code);
  if (!feature) continue;
  const raw = bboxOfGeometry(feature.geometry);
  if (!raw) continue;
  if (zones.some((z) => overlaps(z.bbox, raw))) continue;
  // Marge de 0,002° pour couvrir les îlots et le trait de côte.
  const bbox = [raw[0] - 0.002, raw[1] - 0.002, raw[2] + 0.002, raw[3] + 0.002];
  discovered.push({ code, nom: String(d.nom || feature.properties?.nom_officiel || code), bbox });
}

if (!discovered.length) {
  process.stdout.write('aucun département hors du plan existant : rien à télécharger\n');
  process.exit(0);
}

process.stdout.write(`départements hors plan : ${discovered.length} · ${discovered.map((d) => `${d.code} ${d.nom}`).join(', ')}\n`);

const tasks = [];
const seen = new Map();
for (const d of discovered) {
  d.plan = {};
  for (const z of ZOOMS) {
    const x0 = tileX(d.bbox[0], z), x1 = tileX(d.bbox[2], z);
    const y0 = tileY(d.bbox[3], z), y1 = tileY(d.bbox[1], z);
    const tiles = [];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const cle = `${z}/${x}/${y}`;
        tiles.push({ z, x, y, cle });
        let t = seen.get(cle);
        if (!t) {
          t = { z, x, y, cle, departements: [] };
          seen.set(cle, t);
          tasks.push(t);
        }
        t.departements.push(d.code);
      }
    }
    d.plan[z] = { x0, x1, y0, y1, count: tiles.length, tiles: tiles.map((t) => t.cle) };
  }
}

process.stdout.write(`plan DOM : ${tasks.length} tuile(s) uniques (z7/z9/z11)\n`);
fs.mkdirSync(OUT, { recursive: true });

const stats = {
  demandees: tasks.length,
  presentes: 0,
  telechargees: 0,
  absentes: [],
  invalides: [],
  octets: 0,
};
let index = 0;

async function telecharger(t) {
  const dossier = path.join(OUT, String(t.z));
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `${t.x}_${t.y}.png`);
  if (fs.existsSync(fichier) && fs.statSync(fichier).size > 500) {
    stats.presentes += 1;
    return;
  }
  const url = `${TUILE}/${t.z}/${t.x}/${t.y}.png`;
  let derniere = '';
  for (let essai = 0; essai < 3; essai++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) {
        stats.absentes.push({ tuile: t.cle, departements: t.departements, raison: 'HTTP 404' });
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const estPng =
        buf.length >= 33 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      const largeur = estPng ? buf.readUInt32BE(16) : 0;
      const hauteur = estPng ? buf.readUInt32BE(20) : 0;
      if (!estPng || largeur !== 256 || hauteur !== 256) {
        stats.invalides.push({ tuile: t.cle, raison: estPng ? `${largeur}×${hauteur}` : 'pas un PNG' });
        return;
      }
      fs.writeFileSync(fichier, buf);
      stats.telechargees += 1;
      stats.octets += buf.length;
      if (stats.telechargees % 50 === 0) process.stdout.write(`${stats.telechargees} tuile(s) téléchargée(s)\n`);
      return;
    } catch (error) {
      derniere = String(error.message || error);
      if (essai < 2) await pause(400 * (essai + 1));
    }
  }
  stats.absentes.push({ tuile: t.cle, departements: t.departements, raison: derniere || 'échec' });
}

async function ouvrier() {
  while (index < tasks.length) await telecharger(tasks[index++]);
}
await Promise.all(Array.from({ length: PARALLELE }, ouvrier));

const departements = discovered.map((d) => {
  const parZoom = {};
  let totalAbsentes = 0, totalPresentes = 0;
  for (const z of ZOOMS) {
    const tiles = d.plan[z].tiles;
    const absentes = tiles.filter((cle) => stats.absentes.some((a) => a.tuile === cle)).length;
    const invalides = tiles.filter((cle) => stats.invalides.some((a) => a.tuile === cle)).length;
    totalAbsentes += absentes;
    totalPresentes += tiles.length - absentes - invalides;
    parZoom[z] = { tuiles: tiles.length, disponibles: tiles.length - absentes - invalides, absentes, invalides };
  }
  const latMoy = (d.bbox[1] + d.bbox[3]) / 2;
  return {
    code: d.code,
    nom: d.nom,
    bbox: d.bbox.map((v) => round(v, 5)),
    resolutionMetresParPixelZ11: round((40075016.686 * Math.cos(latMoy * RAD)) / (256 * 2 ** 11), 2),
    tuilesDemandees: ZOOMS.reduce((s, z) => s + d.plan[z].count, 0),
    tuilesDisponibles: totalPresentes,
    tuilesAbsentes: totalAbsentes,
    parZoom,
  };
});

const rapport = {
  genereLe: new Date().toISOString(),
  source: 'elevation-tiles-prod Terrarium (tuiles PNG 256 × 256) · départements geo.api.gouv.fr + WFS ADMINEXPRESS',
  planMetropolitain: PLAN,
  departementsTotal: Array.isArray(deptList) ? deptList.length : null,
  departementsHorsPlan: departements.length,
  tuiles: {
    demandees: stats.demandees,
    presentesAvant: stats.presentes,
    telechargees: stats.telechargees,
    octets: stats.octets,
    absentes: stats.absentes.length,
    invalides: stats.invalides.length,
    listeAbsentes: stats.absentes,
    listeInvalides: stats.invalides,
  },
  departements,
};
fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, `${JSON.stringify(rapport, null, 2)}\n`);
process.stdout.write(
  `\n${departements.length} département(s) hors plan · ${stats.demandees} tuile(s) demandée(s) · ` +
    `${stats.telechargees} téléchargée(s), ${stats.presentes} déjà là, ${stats.absentes.length} absente(s), ` +
    `${stats.invalides.length} invalide(s) · ${(stats.octets / 1048576).toFixed(1)} Mo · rapport ${REPORT}\n`,
);

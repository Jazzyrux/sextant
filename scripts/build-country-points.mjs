/**
 * Points de pays tirés de la forme du pays (Natural Earth admin-0, 1:10m).
 *
 * Une source qui publie un pays mais pas de coordonnées a besoin d'un point
 * par pays, nommé et cité. Ce script lit le paquet déjà embarqué
 * `src/data/local_data/natural_earth/countries.json` (domaine public, même
 * commit que `meta.commit`) et écrit `src/worldFeeds/countryPoints.json` :
 * un point intérieur par code ISO3, au milieu du plus large intervalle
 * horizontal du plus grand polygone — le centre visuel de la forme, jamais
 * une coordonnée inventée et jamais (0, 0).
 *
 *   node scripts/build-country-points.mjs          # écrit la table
 *   node scripts/build-country-points.mjs --check  # vérifie qu'elle est à jour
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url);
const PACK = new URL('src/data/local_data/natural_earth/countries.json', ROOT);
const OUT = new URL('src/worldFeeds/countryPoints.json', ROOT);

// Codes de l'amont qui diffèrent du code Natural Earth, déclarés à la main :
// UNHCR écrit PSE, SSD et ESH là où Natural Earth écrit PSX, SDS et SAH.
const ALIASES = Object.freeze({
  PSE: 'PSX',
  SSD: 'SDS',
  ESH: 'SAH',
});

/** Une bague encodée : entiers en 10^-decimals degrés, premier absolu. */
function decodeRing(encoded, decimals) {
  const factor = 10 ** decimals;
  const ring = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    x += encoded[i];
    y += encoded[i + 1];
    ring.push([x / factor, y / factor]);
  }
  return ring;
}

/**
 * Le plus large intervalle horizontal intérieur d'un polygone, sur `rows`
 * latitudes. Les croisements de toutes les bagues sont comptés ensemble
 * (règle pair-impair), donc un trou n'est jamais traversé. La largeur est
 * ramenée en degrés de longitude réels pour ne pas préférer le nord.
 */
export function widestChord(part, rows = 160) {
  const [outer] = part;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [x, y] of outer) {
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  if (!(north > south)) return null;
  let best = null;
  for (let i = 1; i < rows; i += 1) {
    const y = south + ((north - south) * i) / rows;
    const xs = [];
    for (const ring of part) {
      for (let j = 0; j < ring.length; j += 1) {
        const a = ring[j];
        const b = ring[(j + 1) % ring.length];
        if (a[1] > y === b[1] > y) continue;
        xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    const scale = Math.cos((y * Math.PI) / 180);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const width = (xs[k + 1] - xs[k]) * scale;
      if (width > 0 && (!best || width > best.width))
        best = { x: (xs[k] + xs[k + 1]) / 2, y, width };
    }
  }
  return best;
}

/** Aire planaire d'une bague, pour choisir le plus grand polygone. */
function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1)
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(area / 2);
}

/** Le point d'un pays : le milieu du plus large intervalle de sa plus grande part. */
export function countryPoint(feature, decimals) {
  const parts = (feature.polygons || []).map((poly) =>
    poly.map((ring) => decodeRing(ring, decimals)),
  );
  let best = null;
  let bestArea = -1;
  for (const part of parts) {
    const area = ringArea(part[0] || []);
    if (area > bestArea) bestArea = area;
  }
  for (const part of parts) {
    if (ringArea(part[0] || []) !== bestArea) continue;
    const chord = widestChord(part);
    if (chord && (!best || chord.width > best.width)) best = chord;
  }
  if (!best) return null;
  return {
    lat: Math.round(best.y * 10_000) / 10_000,
    lon: Math.round(best.x * 10_000) / 10_000,
  };
}

/** La table entière, triée par code : un point par pays, rien d'autre. */
export function buildCountryPoints(pack) {
  const decimals = pack?.meta?.decimals ?? 3;
  const points = {};
  for (const feature of pack?.features || []) {
    const iso = String(feature?.iso || '').trim();
    if (!iso) continue;
    const point = countryPoint(feature, decimals);
    if (!point) continue;
    points[iso] = { name: feature.nameEn || feature.name, ...point };
  }
  const sorted = {};
  for (const iso of Object.keys(points).sort()) sorted[iso] = points[iso];
  return {
    meta: {
      title:
        'Points de pays tirés de la forme — Natural Earth admin-0, 1:10m (domaine public)',
      source: pack?.meta?.url || '',
      sha256: pack?.meta?.sha256 || '',
      commit: pack?.meta?.commit || '',
      license:
        'Domaine public (Natural Earth, https://www.naturalearthdata.com/about/terms-of-use/)',
      method:
        'milieu du plus large intervalle horizontal du plus grand polygone, en degrés, 4 décimales',
      script: 'scripts/build-country-points.mjs',
      aliases: ALIASES,
    },
    points: sorted,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pack = JSON.parse(readFileSync(PACK, 'utf8'));
  const table = buildCountryPoints(pack);
  const text = `${JSON.stringify(table, null, 1)}\n`;
  if (process.argv.includes('--check')) {
    const current = readFileSync(OUT, 'utf8');
    if (current !== text) {
      console.error('countryPoints.json n est pas a jour : relancer le script');
      process.exit(1);
    }
    console.log(`countryPoints.json a jour : ${Object.keys(table.points).length} pays`);
  } else {
    writeFileSync(OUT, text);
    console.log(`countryPoints.json ecrit : ${Object.keys(table.points).length} pays`);
  }
}

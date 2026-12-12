/**
 * Le centre d'un pays, à partir de son code — ISO2 ou ISO3.
 *
 * La correspondance ISO2 ↔ ISO3 n'est écrite nulle part à la main : les 260
 * formes Natural Earth déjà embarquées (`iso`, `iso2`) la portent, et les
 * points viennent de `src/worldFeeds/countryPoints.json`, écrit par
 * `scripts/build-country-points.mjs` (milieu du plus large intervalle
 * horizontal du plus grand polygone). Une source qui nomme un pays mais ne
 * donne aucune coordonnée est posée là, et le relevé le dit : jamais une
 * position plus fine que ce que la source déclare, jamais (0, 0).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const POINTS = 'src/worldFeeds/countryPoints.json';
const SHAPES = 'src/data/local_data/natural_earth/countries.json';
const CODE3 = /^[A-Z]{3}$/;
const CODE2 = /^[A-Z]{2}$/;

let table = null;

/**
 * Taille d'une forme, en sommets encodés. Sert d'arbitre quand deux formes
 * portent le même ISO2 : Clipperton (8 sommets) partage `FR` avec la France
 * (1 616). Une source qui dit « FR » parle de la France ; six codes sont dans
 * ce cas (`AU`, `KZ`, `BR`, `FR`, `GB`, et le code vide `-99`).
 */
function weightOf(shape) {
  return (shape?.polygons || []).reduce(
    (total, polygon) => total + (Array.isArray(polygon?.[0]) ? polygon[0].length : polygon?.length || 0),
    0,
  );
}

function load() {
  if (table) return table;
  const points = JSON.parse(readFileSync(`${ROOT}${POINTS}`, 'utf8')).points || {};
  const shapes = JSON.parse(readFileSync(`${ROOT}${SHAPES}`, 'utf8')).features || [];
  const byCode = new Map();
  const byCode2 = new Map();
  for (const shape of shapes) {
    const code3 = String(shape?.iso || '').trim().toUpperCase();
    if (!CODE3.test(code3)) continue;
    const point = points[code3];
    if (!point) continue;
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const code2 = String(shape?.iso2 || '').trim().toUpperCase();
    const entry = {
      code2: CODE2.test(code2) ? code2 : null,
      code3,
      name: point.name || shape.name || code3,
      lat,
      lon,
      basis: 'country-centre',
    };
    byCode.set(code3, entry);
    if (!entry.code2) continue;
    // Deux arbitres, dans cet ordre : un pays souverain passe avant une
    // nation constitutive (l'Écosse et le Royaume-Uni portent `GB`), puis la
    // plus grande forme (la France avant Clipperton).
    const rank = shape?.type === 'Country' ? 1 : 0;
    const score = rank * 1e9 + weightOf(shape);
    const previous = byCode2.get(entry.code2);
    if (!previous || score > previous.score)
      byCode2.set(entry.code2, { entry, score });
  }
  for (const [code2, { entry }] of byCode2) byCode.set(code2, entry);
  table = byCode;
  return table;
}

/** Le code ISO3 d'un code ISO2 ou ISO3 ; `null` si le pays n'est pas connu. */
export function iso3For(code) {
  return normalize(code)?.code3 || null;
}

function normalize(code) {
  const key = String(code ?? '').trim().toUpperCase();
  if (!CODE2.test(key) && !CODE3.test(key)) return null;
  return load().get(key) || null;
}


/**
 * `{ code2, code3, name, lat, lon, basis }` pour un pays connu, `null` sinon.
 * Un nom de pays n'est pas accepté : une correspondance de nom devinée serait
 * une position inventée.
 */
export function countryCentre(code) {
  const entry = normalize(code);
  return entry ? { ...entry } : null;
}

/**
 * Le point d'une source posée au centre de son pays. La source ne donne aucune
 * coordonnée : le point dit d'où il vient, dans son texte et dans sa base.
 */
export function countryCentrePoint(label, centre) {
  if (!centre) return null;
  const name = String(label || centre.name).trim();
  return {
    lon: centre.lon,
    lat: centre.lat,
    title: name.includes(centre.name) ? name : `${name} — ${centre.name}`,
    meta: `position : ${centre.basis} · ${centre.code3}`,
  };
}

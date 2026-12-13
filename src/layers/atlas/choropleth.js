/**
 * Choroplèthe des pays pour les indicateurs d'atlas.
 *
 * Un indicateur pays n'est plus une nuée de points : chaque pays reçoit une
 * valeur (le nombre d'objets qu'il publie, ou la somme d'un champ numérique),
 * une couleur tirée d'un dégradé continu, et une place dans une échelle par
 * quantiles. Un pays sans valeur garde sa géométrie et une couleur distincte :
 * l'absence est visible, jamais confondue avec le zéro.
 *
 * Géométrie : Natural Earth admin-0 pays, domaine public, polygones complets
 * (pas des centroïdes) — `src/data/local_data/natural_earth/countries.json`,
 * construit par `scripts/build-admin-packs.mjs`, licence et commit dans son
 * `meta`. La jointure se fait par code ISO : `point.country` (ISO 3166-1
 * alpha-2) est confronté aux champs `iso2`, `iso` et `country` du paquet.
 *
 * Module PUR : aucun import Cesium, testable sous node:test. Le dessin lit le
 * résultat ; il ne recalcule rien.
 */

import { loadBundledJson } from '../../data/bundledJson.js';
import { decodeRing } from '../../data/adminBoundaries.js';
import { msg } from '../../i18n/marker.js';

/** Méthode de discrétisation annoncée par la légende. */
export const CHOROPLETH_METHOD = 'quantiles';
/** Nombre de classes par défaut ; une échelle plus courte est possible. */
export const CHOROPLETH_BUCKETS = 6;
/** Couleur d'un pays sans valeur : gris froid, plus sombre que le fond. */
export const NO_VALUE_COLOR = '#4b5563';
/** Dégradé continu, clair → dense (ColorBrewer Blues, 6 classes). */
export const CHOROPLETH_RAMP = Object.freeze([
  '#eff6ff',
  '#dbeafe',
  '#bfdbfe',
  '#93c5fd',
  '#3b82f6',
  '#1e40af',
]);

const PACK_URL = new URL(
  '../../data/local_data/natural_earth/countries.json',
  import.meta.url,
);

/** Codes qu'une source écrit autrement que l'ISO 3166-1 alpha-2. */
const CODE_ALIASES = Object.freeze({
  UK: 'GB',
  EL: 'GR',
  AN: 'NL',
  XK: 'XK',
  KV: 'XK',
});

/** Un code pays normalisé : deux ou trois lettres, en majuscules. */
export function normalizeCountryCode(value) {
  const code = String(value ?? '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2,3}$/.test(code)) return null;
  return CODE_ALIASES[code] || code;
}

/** Le code pays d'un point d'atlas, ou null s'il n'en porte pas. */
export function countryCodeOf(point) {
  return normalizeCountryCode(
    point?.country ?? point?.countryCode ?? point?.iso2 ?? null,
  );
}

/** Le nombre lu, sans nouvelle précision : un entier groupé pour la légende. */
export function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Valeur par pays : le nombre de points, ou la somme d'un champ numérique.
 * Un point sans code pays est compté à part, jamais rangé dans un pays voisin.
 */
export function countryValues(points, { valueField = null } = {}) {
  const totals = new Map();
  let withoutCountry = 0;
  let used = 0;
  for (const point of points || []) {
    const code = countryCodeOf(point);
    if (!code) {
      withoutCountry += 1;
      continue;
    }
    const raw =
      valueField === null ? 1 : Number(point?.[valueField]);
    if (!Number.isFinite(raw)) {
      withoutCountry += 1;
      continue;
    }
    const row = totals.get(code) || { code, value: 0, count: 0 };
    row.value += raw;
    row.count += 1;
    totals.set(code, row);
    used += 1;
  }
  return { totals, withoutCountry, used };
}

/**
 * Seuils par quantiles : `buckets + 1` bornes croissantes, de la plus petite
 * valeur publiée à la plus grande. Des valeurs égales ne créent pas de classe
 * vide : les bornes doublons disparaissent et l'échelle est plus courte.
 */
export function quantileThresholds(values, buckets = CHOROPLETH_BUCKETS) {
  const sorted = (values || [])
    .map(Number)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (!sorted.length) return [];
  const wanted = Math.max(1, Math.floor(Number(buckets) || 1));
  const bounds = [];
  for (let index = 0; index <= wanted; index += 1) {
    // Quantile de rang index/wanted, interpolé entre deux valeurs voisines.
    const position = (sorted.length - 1) * (index / wanted);
    const low = Math.floor(position);
    const high = Math.ceil(position);
    const weight = position - low;
    bounds.push(sorted[low] * (1 - weight) + sorted[high] * weight);
  }
  const unique = [];
  for (const bound of bounds)
    if (!unique.length || bound > unique[unique.length - 1]) unique.push(bound);
  // Toutes les valeurs égales : une seule classe, définie par deux bornes
  // identiques. Sans cela il n'y aurait aucune classe et aucune couleur.
  if (unique.length === 1) return [unique[0], unique[0]];
  return unique;
}

/** L'indice de classe d'une valeur : 0 pour la première, la dernière au plus. */
export function bucketOf(value, thresholds) {
  if (!Array.isArray(thresholds) || thresholds.length < 2) return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) return -1;
  for (let index = 0; index < thresholds.length - 1; index += 1)
    if (number <= thresholds[index + 1]) return index;
  return thresholds.length - 2;
}

/** La couleur du dégradé pour une classe ; la dernière classe est la plus dense. */
export function colorForBucket(index, lastIndex) {
  if (index < 0) return NO_VALUE_COLOR;
  const span = Math.max(1, Number(lastIndex) || 0);
  const position = Math.round((index / span) * (CHOROPLETH_RAMP.length - 1));
  return CHOROPLETH_RAMP[Math.min(CHOROPLETH_RAMP.length - 1, Math.max(0, position))];
}

/** Les classes lisibles : bornes, couleur et nombre de pays dans chacune. */
export function buildRanges(thresholds, totals) {
  const ranges = [];
  const last = thresholds.length - 2;
  for (let index = 0; index <= last; index += 1) {
    ranges.push({
      index,
      from: thresholds[index],
      to: thresholds[index + 1],
      color: colorForBucket(index, last),
      countries: 0,
    });
  }
  for (const row of totals.values()) {
    const index = bucketOf(row.value, thresholds);
    if (ranges[index]) ranges[index].countries += 1;
  }
  return ranges;
}

/**
 * Le choroplèthe complet.
 *
 * @param {object} options
 * @param {Array} options.points      points d'atlas (chacun avec `country`)
 * @param {Array} [options.countries] relevé publié : `{ code, value }`, sans
 *                                    point — le site publié n'a pas de serveur
 * @param {Array} options.shapes      pays de `loadCountryShapes()`
 * @param {number} [options.buckets]  nombre de classes demandé
 * @param {string} [options.unit]     unité lue dans la légende
 * @param {string|null} [options.valueField] champ sommé ; absent = un point = 1
 * @param {object} [options.provenance] source, licence, date, géométrie
 */
export function buildChoropleth({
  points = [],
  countries: published = [],
  shapes = [],
  buckets = CHOROPLETH_BUCKETS,
  unit = 'objets',
  valueField = null,
  provenance = {},
} = {}) {
  const { totals, withoutCountry, used } = countryValues(points, { valueField });
  // Un relevé publié donne une valeur par code pays, sans point : c'est ce
  // qu'un site sans serveur peut lire, et le pays colorié n'a pas besoin de
  // ses points pour être dessiné.
  for (const entry of published || []) {
    const code = normalizeCountryCode(
      entry?.code ?? entry?.country ?? entry?.iso2,
    );
    const value = Number(entry?.value ?? entry?.count);
    if (!code || !Number.isFinite(value)) continue;
    const row = totals.get(code);
    if (row) {
      row.value += value;
      row.count += 1;
    } else {
      totals.set(code, { code, value, count: 1 });
    }
  }
  const byIso2 = new Map();
  const byIso3 = new Map();
  for (const code of totals.keys()) {
    if (code.length === 2) byIso2.set(code, code);
    else byIso3.set(code, code);
  }
  // Un pays est joint par son ISO2, sinon par son ISO3 (une source peut
  // publier `CHE` et non `CH`).
  const values = new Map();
  for (const row of totals.values()) {
    const shape = shapes.find(
      (candidate) =>
        candidate.code === row.code || candidate.iso3 === row.code,
    );
    if (!shape?.code) continue;
    const known = values.get(shape.code);
    if (known) {
      known.value += row.value;
      known.count += row.count;
    } else {
      values.set(shape.code, {
        code: shape.code,
        value: row.value,
        count: row.count,
      });
    }
  }
  const thresholds = quantileThresholds(
    [...values.values()].map((row) => row.value),
    buckets,
  );
  const lastIndex = Math.max(0, thresholds.length - 2);
  const countries = [];
  const missingCodes = [];
  for (const shape of shapes) {
    const row = values.get(shape.code);
    if (!row) {
      missingCodes.push(shape.code);
      countries.push({
        code: shape.code,
        iso3: shape.iso3 || null,
        name: shape.name,
        value: null,
        count: 0,
        bucket: -1,
        color: NO_VALUE_COLOR,
        hasValue: false,
      });
      continue;
    }
    const index = bucketOf(row.value, thresholds);
    countries.push({
      code: shape.code,
      iso3: shape.iso3 || null,
      name: shape.name,
      value: row.value,
      count: row.count,
      bucket: index,
      color: colorForBucket(index, lastIndex),
      hasValue: true,
    });
  }
  const covered = countries.filter((country) => country.hasValue).length;
  const valuesIn = countries
    .filter((country) => country.hasValue)
    .map((country) => country.value);
  const ranges = buildRanges(thresholds, values);
  return {
    ok: covered > 0 && thresholds.length >= 2,
    method: CHOROPLETH_METHOD,
    unit,
    geometry: 'Natural Earth admin-0 pays (polygones complets)',
    buckets: ranges,
    thresholds,
    countries,
    covered,
    missing: missingCodes.length,
    missingCodes,
    min: valuesIn.length ? Math.min(...valuesIn) : null,
    max: valuesIn.length ? Math.max(...valuesIn) : null,
    pointsUsed: used,
    pointsWithoutCountry: withoutCountry,
    noValueColor: NO_VALUE_COLOR,
    provenance: Object.freeze({ ...provenance }),
    // Ce que le dégradé trahit : la classe est un quantile, pas une valeur
    // absolue ; un pays gris n'a publié aucune valeur, ce n'est pas un zéro.
    reading:
      'Couleur = classe de quantiles sur la plage publiée ; gris = pays sans valeur (pas un zéro).',
  };
}

/** Une légende courte, lisible par un panneau : bornes, unité, couverture. */
export function choroplethLegend(choropleth) {
  if (!choropleth?.ok) return null;
  return {
    title: msg('Indicateur par pays'),
    method: choropleth.method,
    unit: choropleth.unit,
    geometry: choropleth.geometry,
    min: choropleth.min,
    max: choropleth.max,
    minLabel: formatNumber(choropleth.min),
    maxLabel: formatNumber(choropleth.max),
    covered: choropleth.covered,
    missing: choropleth.missing,
    noValueColor: choropleth.noValueColor,
    reading: choropleth.reading,
    provenance: choropleth.provenance,
    buckets: choropleth.buckets.map((bucket) => ({
      color: bucket.color,
      from: bucket.from,
      to: bucket.to,
      fromLabel: formatNumber(bucket.from),
      toLabel: formatNumber(bucket.to),
      countries: bucket.countries,
    })),
  };
}

function ringVertices(part) {
  return (part || []).reduce((sum, ring) => sum + (ring?.length || 0), 0);
}

/** Charge et décode les polygones admin-0 une seule fois. */
let shapesPromise = null;

export function loadCountryShapes() {
  if (!shapesPromise) {
    shapesPromise = loadBundledJson(PACK_URL).then((pack) => {
      const decimals = pack?.meta?.decimals ?? 3;
      // Un même code ISO couvre plusieurs entités Natural Earth : la
      // métropole et ses îles (France + Clipperton, Corse…). Un pays est UNE
      // entrée, avec toutes ses parties — jamais une seule choisie au hasard.
      const byCode = new Map();
      for (const feature of pack?.features || []) {
        const code = normalizeCountryCode(feature.iso2);
        if (!code) continue;
        const polygons = (feature.polygons || []).map((part) =>
          part.map((ring) => decodeRing(ring, decimals)),
        );
        if (!polygons.length) continue;
        const vertices = polygons.reduce(
          (sum, part) => sum + part.reduce((n, ring) => n + ring.length, 0),
          0,
        );
        const known = byCode.get(code);
        if (known) {
          // La plus grande entité donne le nom ; toutes gardent leurs formes.
          known.polygons.push(...polygons);
          if (vertices > known.vertices) {
            known.vertices = vertices;
            known.name = feature.name || feature.country || known.name;
            known.type = feature.type || known.type;
          }
          continue;
        }
        byCode.set(code, {
          code,
          iso3: normalizeCountryCode(feature.iso),
          name: feature.name || feature.country || code,
          type: feature.type || null,
          polygons,
          vertices,
        });
      }
      // La partie principale d'abord : le libellé et la première forme d'un
      // pays se lisent sur sa métropole, jamais sur un îlot isolé.
      return [...byCode.values()].map(({ vertices, ...shape }) => ({
        ...shape,
        polygons: shape.polygons
          .slice()
          .sort((left, right) => ringVertices(right) - ringVertices(left)),
      }));
    });
  }
  return shapesPromise;
}

/** Test seam : oublie le paquet chargé. */
export function resetCountryShapes() {
  shapesPromise = null;
}

/** Métadonnées du paquet, pour la fiche (licence, date, commit). */
export function countryShapeMetadata() {
  return loadBundledJson(PACK_URL).then((pack) => ({
    title: pack?.meta?.title || msg('Natural Earth admin-0 pays'),
    source: pack?.meta?.source || null,
    url: pack?.meta?.url || null,
    license: pack?.meta?.license || 'Domaine public',
    commit: pack?.meta?.commit || null,
    sha256: pack?.meta?.sha256 || null,
  }));
}

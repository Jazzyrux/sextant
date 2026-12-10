/**
 * Différentiel de la fenêtre géographique.
 *
 * Six copies du test de `bbox` vivaient dans le dépôt. Ce fichier garde ces
 * copies comme références (recopiées telles quelles, avant remplacement) et
 * compare chacune à `services/shared/bbox.js` sur une grille de points : bornes
 * exactes, points juste à l'extérieur, et de part et d'autre de l'antiméridien
 * (`west > east`). Une seule divergence fait échouer le test.
 *
 * Le passage MCP des entreprises normalise sa boîte avec `bboxOf` avant de
 * filtrer ; il est donc comparé sur la boîte normalisée, comme il la reçoit.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { bboxOf, insideBbox } from './bbox.js';

/* ---------------------------------------------------------------- */
/* Les six versions d'avant, recopiées mot pour mot                    */
/* ---------------------------------------------------------------- */

// 1. services/shared/ckan.js
function fromCkan(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (lat < south || lat > north) return false;
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

// 2. services/pipeline/atlas/runtime.mjs
function fromAtlas(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (lat < south || lat > north) return false;
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

// 3, 4 et 5. le prédicat en ligne de places.mjs, defibrillators.mjs, indicators.mjs
function fromInlineFilter(point, bbox) {
  const box =
    Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  if (!box || box.some((value) => !Number.isFinite(value))) return true;
  const [west, south, east, north] = box;
  return (
    point.lat >= south &&
    point.lat <= north &&
    (west <= east
      ? point.lon >= west && point.lon <= east
      : point.lon >= west || point.lon <= east)
  );
}

// 6. le passage MCP des entreprises
function bboxOfBefore(value) {
  if (!value) return null;
  const parts = Array.isArray(value)
    ? value
    : String(value)
        .split(',')
        .map((part) => part.trim());
  if (parts.length !== 4) return null;
  const numbers = parts.map(Number);
  return numbers.every(Number.isFinite) ? numbers : null;
}

function fromBusinessRows(row, bbox) {
  if (!bbox) return true;
  const [west, south, east, north] = bbox;
  return (
    row.lat >= south &&
    row.lat <= north &&
    (west <= east
      ? row.lon >= west && row.lon <= east
      : row.lon >= west || row.lon <= east)
  );
}

const VERSIONS = [
  ['ckan', (point, box) => fromCkan(point.lat, point.lon, box)],
  ['atlas', (point, box) => fromAtlas(point.lat, point.lon, box)],
  ['places', fromInlineFilter],
  ['defibrillators', fromInlineFilter],
  ['indicators', fromInlineFilter],
  ['bbox.js', (point, box) => insideBbox(point.lat, point.lon, box)],
];

/* ---------------------------------------------------------------- */
/* La grille                                                          */
/* ---------------------------------------------------------------- */

const BOXES = [
  ['normale', [-10, 40, 10, 50]],
  ['antiméridien', [170, -10, -170, 10]],
  ['antiméridien étroit', [179.5, 0, -179.5, 1]],
  ['monde', [-180, -90, 180, 90]],
  ['dégénérée', [5, 5, 5, 5]],
  ['lat inversée', [-10, 50, 10, 40]],
  ['même méridien', [10, 40, -10, 50]],
  ['west = east', [3, -5, 3, 5]],
  ['marge de 2°', [-12, 38, 12, 52]],
  ['marge négative', [-8, 42, 8, 48]],
  ['texte dans un nombre', ['a', 40, 10, 50]],
  ['NaN', [Number.NaN, 40, 10, 50]],
  ['trois valeurs', [0, 0, 0]],
  ['cinq valeurs', [0, 0, 0, 0, 0]],
  ['chaîne', '0,0,1,1'],
  ['null', null],
  ['absente', undefined],
];

const LATS = [];
for (let lat = -95; lat <= 95; lat += 5) LATS.push(lat);
LATS.push(-10, 0, 1, -1, 10, 40, 50);
const LONS = [];
for (let lon = -185; lon <= 185; lon += 5) LONS.push(lon);
LONS.push(-179.5, -170, -10, 0, 3, 10, 170, 179.5);

/** Tous les points de la grille, plus ceux posés sur une borne ou à côté. */
function pointsFor(box) {
  const points = [];
  for (const lat of LATS) for (const lon of LONS) points.push({ lat, lon });
  const [west, south, east, north] = Array.isArray(box)
    ? box.map(Number)
    : [NaN, NaN, NaN, NaN];
  for (const delta of [0, 1e-9, -1e-9, 1, -1]) {
    points.push({ lat: south + delta, lon: west + delta });
    points.push({ lat: south + delta, lon: east + delta });
    points.push({ lat: north + delta, lon: west + delta });
    points.push({ lat: north + delta, lon: east + delta });
  }
  points.push({ lat: 0, lon: Number.NaN });
  points.push({ lat: Number.POSITIVE_INFINITY, lon: 0 });
  points.push({ lat: Number.NEGATIVE_INFINITY, lon: 0 });
  return points;
}

function firstDifference(versions, box) {
  const [referenceName, reference] = versions[0];
  for (const point of pointsFor(box)) {
    const expected = reference(point, box);
    for (const [name, version] of versions.slice(1)) {
      const actual = version(point, box);
      if (actual !== expected)
        return `${JSON.stringify(box)} lat=${point.lat} lon=${point.lon} : ${referenceName}=${expected} ${name}=${actual}`;
    }
  }
  return null;
}

test('les six copies rendent le même verdict que bbox.js sur toute la grille', () => {
  const differences = [];
  let compared = 0;
  for (const [name, box] of BOXES) {
    const difference = firstDifference(VERSIONS, box);
    if (difference) differences.push(`${name} — ${difference}`);
    compared += pointsFor(box).length * (VERSIONS.length - 1);
  }
  assert.deepEqual(differences, []);
  assert.ok(compared > 100_000, `seulement ${compared} comparaisons`);
});

test('le passage MCP, une fois bboxOf appliqué, donne le même verdict', () => {
  const differences = [];
  let compared = 0;
  for (const [name, box] of BOXES) {
    const normalized = bboxOfBefore(box);
    // MCP ne filtre rien quand bboxOf rend null : rien à comparer.
    if (normalized === null) continue;
    const difference = firstDifference(
      [
        ['ckan', (point, value) => fromCkan(point.lat, point.lon, value)],
        ['bbox.js', (point, value) => insideBbox(point.lat, point.lon, value)],
        ['business-rows', (point) => fromBusinessRows(point, normalized)],
      ],
      normalized,
    );
    if (difference) differences.push(`${name} — ${difference}`);
    compared += pointsFor(normalized).length * 2;
  }
  assert.deepEqual(differences, []);
  assert.ok(compared > 10_000, `seulement ${compared} comparaisons`);
});

test('écart assumé : une coordonnée non finie n’est dans aucune boîte', () => {
  // `lat < south || lat > north` est faux pour NaN : ckan.js et runtime.mjs
  // laissaient alors la longitude décider. `bbox.js` refuse le point, comme le
  // prédicat en ligne. Aucun appelant ne peut produire cette valeur :
  // pointFromRecord, finite() et le contrôle GeoJSON refusent une coordonnée
  // non finie avant le filtre. L'écart est donc assumé, pas subi.
  const box = [-10, 40, 10, 50];
  assert.equal(fromCkan(Number.NaN, 0, box), true);
  assert.equal(fromAtlas(Number.NaN, 0, box), true);
  assert.equal(fromInlineFilter({ lat: Number.NaN, lon: 0 }, box), false);
  assert.equal(fromBusinessRows({ lat: Number.NaN, lon: 0 }, box), false);
  assert.equal(insideBbox(Number.NaN, 0, box), false);
  assert.equal(insideBbox(0, Number.NaN, box), false);
  assert.equal(insideBbox(Number.POSITIVE_INFINITY, 0, box), false);
});

test('différentiel du lot 17 : tous les points comptés, aucun écart fini', (t) => {
  const finite = [];
  const nonFinite = [];
  let compared = 0;
  for (const [name, box] of BOXES) {
    // La latitude `NaN` manque à la grille : c'est justement le seul écart admis.
    const points = pointsFor(box);
    points.push(
      { lat: Number.NaN, lon: 0 },
      { lat: Number.NaN, lon: 5 },
      { lat: 0, lon: Number.NaN },
    );
    for (const point of points) {
      for (const [versionName, version] of VERSIONS.slice(0, 5)) {
        compared += 1;
        const expected = version(point, box);
        const actual = insideBbox(point.lat, point.lon, box);
        if (actual === expected) continue;
        const entry = `${name} ${versionName} lat=${point.lat} lon=${point.lon}`;
        const target =
          Number.isFinite(point.lat) && Number.isFinite(point.lon)
            ? finite
            : nonFinite;
        target.push(entry);
      }
    }
  }
  t.diagnostic(
    `${compared} comparaisons, ${finite.length} écart(s) sur coordonnées finies, ${nonFinite.length} écart(s) sur coordonnée non finie`,
  );
  assert.deepEqual(finite, []);
  assert.ok(compared > 100_000, `seulement ${compared} comparaisons`);
  // Le seul écart admis : une latitude `NaN` laissait la copie de ckan.js et
  // celle de runtime.mjs décider sur la longitude. Tout le reste est identique.
  for (const entry of nonFinite)
    assert.match(entry, / lat=NaN /, `écart non admis : ${entry}`);
});

test('bboxOf rend exactement ce que rendait la lecture du MCP', () => {
  const VALUES = [
    '1,2,3,4',
    ' 1 , 2 , 3 , 4 ',
    '1,2,3',
    '1,2,3,4,5',
    '',
    ' ',
    'a,b,c,d',
    '0,0,0,0',
    '-180,-90,180,90',
    '170,-10,-170,10',
    '1,2,3,Infinity',
    [1, 2, 3, 4],
    ['1', '2', '3', '4'],
    [0, 0, 0],
    [0, 0, 0, 0, 0],
    [1, 2, 3, Number.NaN],
    [],
    null,
    undefined,
    Number.NaN,
    'NaN,2,3,4',
  ];
  for (const value of VALUES) {
    assert.deepEqual(bboxOf(value), bboxOfBefore(value), String(value));
  }
  // Toutes les boîtes de la grille passent la lecture sans changement.
  for (const [, box] of BOXES) {
    if (typeof box === 'string' || Array.isArray(box))
      assert.deepEqual(bboxOf(box), bboxOfBefore(box), String(box));
  }
});

test('la borne est incluse, le point juste dehors est exclu', () => {
  const box = [-10, 40, 10, 50];
  assert.equal(insideBbox(40, -10, box), true);
  assert.equal(insideBbox(50, 10, box), true);
  assert.equal(insideBbox(40 - 1e-9, -10, box), false);
  assert.equal(insideBbox(50 + 1e-9, 10, box), false);
  assert.equal(insideBbox(45, 10 + 1e-9, box), false);
});

test('une boîte qui traverse l’antiméridien garde les deux rives', () => {
  const box = [170, -10, -170, 10];
  assert.equal(insideBbox(0, 175, box), true);
  assert.equal(insideBbox(0, -175, box), true);
  assert.equal(insideBbox(0, 180, box), true);
  assert.equal(insideBbox(0, -180, box), true);
  assert.equal(insideBbox(0, 0, box), false);
  assert.equal(insideBbox(0, 169.999, box), false);
  assert.equal(insideBbox(0, -169.999, box), false);
});

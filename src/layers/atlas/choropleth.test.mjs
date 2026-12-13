/* Le choroplèthe est construit, pas seulement configuré.
 *
 * On vérifie la jointure par code ISO, la discrétisation par quantiles, le
 * dégradé, les bornes et l'unité de la légende, et le sort distinct d'un pays
 * sans valeur. Le test lit aussi le vrai paquet Natural Earth admin-0 : les
 * polygones sont complets, pas des centroïdes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHOROPLETH_BUCKETS,
  NO_VALUE_COLOR,
  bucketOf,
  buildChoropleth,
  choroplethLegend,
  countryCodeOf,
  countryValues,
  formatNumber,
  loadCountryShapes,
  normalizeCountryCode,
  quantileThresholds,
} from './choropleth.js';

const SQUARE = [
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
];

const SHAPES = [
  { code: 'FR', iso3: 'FRA', name: 'France', polygons: SQUARE },
  { code: 'CH', iso3: 'CHE', name: 'Suisse', polygons: SQUARE },
  { code: 'DE', iso3: 'DEU', name: 'Allemagne', polygons: SQUARE },
];

const point = (country) => ({ lat: 0, lon: 0, country });

test('une jointure par code ISO donne une valeur par pays', () => {
  const points = [point('FR'), point('FR'), point('FR'), point('CH')];
  const result = buildChoropleth({ points, shapes: SHAPES, buckets: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.covered, 2);
  assert.equal(result.missing, 1);
  assert.deepEqual(result.missingCodes, ['DE']);
  const fr = result.countries.find((country) => country.code === 'FR');
  const ch = result.countries.find((country) => country.code === 'CH');
  const de = result.countries.find((country) => country.code === 'DE');
  assert.equal(fr.value, 3);
  assert.equal(ch.value, 1);
  assert.equal(de.value, null, 'un pays sans valeur ne vaut pas zéro');
  assert.equal(de.color, NO_VALUE_COLOR, 'un pays sans valeur a son propre style');
  assert.notEqual(fr.color, ch.color, 'deux classes, deux couleurs');
  assert.notEqual(fr.color, NO_VALUE_COLOR);
});

test('un relevé pays publié suffit : des pays coloriés et une légende bornée', () => {
  // Le site publié n'a pas de serveur : la couche lit un relevé de valeurs par
  // code pays, sans aucun point.
  const countries = [
    { code: 'FR', name: 'France', value: 26451 },
    { code: 'CH', name: 'Suisse', value: 45747 },
    { code: 'DE', name: 'Allemagne', value: 1317 },
  ];
  const result = buildChoropleth({
    points: [],
    countries,
    shapes: SHAPES,
    buckets: 2,
  });
  assert.equal(result.ok, true, 'un relevé sans point dessine quand même');
  assert.equal(result.covered, 3);
  assert.equal(result.pointsUsed, 0, 'aucun point n’a été lu');
  const fr = result.countries.find((country) => country.code === 'FR');
  assert.equal(fr.value, 26451, 'la valeur publiée est celle du relevé');
  assert.equal(fr.hasValue, true);
  assert.notEqual(fr.color, NO_VALUE_COLOR);
  const legend = choroplethLegend(result);
  assert.equal(legend.min, 1317, 'borne basse de la légende');
  assert.equal(legend.max, 45747, 'borne haute de la légende');
  assert.equal(legend.covered, 3);
  assert.equal(legend.buckets.length, 2, 'deux classes chiffrées');
});

test('les seuils sont des quantiles croissants, bornés par les valeurs publiées', () => {
  const points = [];
  for (let index = 1; index <= 20; index += 1)
    for (let copy = 0; copy < index; copy += 1) points.push(point('FR'));
  // 20 pays fictifs : on teste la fonction pure sur des valeurs connues.
  const thresholds = quantileThresholds([1, 2, 3, 4, 5, 6, 7, 8], 4);
  assert.equal(thresholds.length, 5);
  assert.equal(thresholds[0], 1);
  assert.equal(thresholds.at(-1), 8);
  for (let index = 1; index < thresholds.length; index += 1)
    assert.ok(thresholds[index] > thresholds[index - 1], 'seuils croissants');
  assert.equal(bucketOf(1, thresholds), 0);
  assert.equal(bucketOf(8, thresholds), 3);
  // La borne haute appartient à sa classe : 4,5 est la fin de la classe 1.
  assert.equal(bucketOf(4.5, thresholds), 1);
  assert.equal(bucketOf(4.5001, thresholds), 2);
  // Valeurs égales : une seule classe, jamais une classe vide ni un NaN.
  const flat = quantileThresholds([5, 5, 5], 6);
  assert.equal(flat.length, 2);
  assert.equal(bucketOf(5, flat), 0);
});

test('la légende porte les bornes, l’unité et la couverture', () => {
  const points = [point('FR'), point('FR'), point('CH'), point(null)];
  const result = buildChoropleth({
    points,
    shapes: SHAPES,
    buckets: 2,
    unit: 'jeux de données',
    provenance: {
      source: 'portails CKAN',
      license: 'Licences par source',
      date: '2026-11-28',
      geometry: 'Natural Earth admin-0',
    },
  });
  const legend = choroplethLegend(result);
  assert.equal(legend.unit, 'jeux de données');
  assert.equal(legend.min, 1);
  assert.equal(legend.max, 2);
  assert.equal(legend.covered, 2);
  assert.equal(legend.missing, 1);
  assert.equal(legend.buckets.length, result.thresholds.length - 1);
  assert.equal(legend.buckets[0].fromLabel, formatNumber(legend.buckets[0].from));
  assert.equal(legend.provenance.date, '2026-11-28');
  assert.match(legend.reading, /quantiles/);
  // Un point sans pays n'est pas rangé de force dans un pays.
  assert.equal(result.pointsWithoutCountry, 1);
  assert.equal(result.pointsUsed, 3);
});

test('un code ISO 3 lettres est joint au pays 2 lettres', () => {
  const result = buildChoropleth({
    points: [point('CHE'), point('CHE'), point('FRA')],
    shapes: SHAPES,
    buckets: 2,
  });
  const ch = result.countries.find((country) => country.code === 'CH');
  const fr = result.countries.find((country) => country.code === 'FR');
  assert.equal(ch.value, 2);
  assert.equal(fr.value, 1);
  assert.equal(normalizeCountryCode('uk'), 'GB');
  assert.equal(countryCodeOf({ country: 'ch' }), 'CH');
});

test('le vrai paquet Natural Earth porte les polygones complets', async () => {
  const shapes = await loadCountryShapes();
  assert.ok(shapes.length > 200, `pays chargés : ${shapes.length}`);
  const france = shapes.find((shape) => shape.code === 'FR');
  const switzerland = shapes.find((shape) => shape.code === 'CH');
  assert.ok(france, 'la France est dans le paquet');
  assert.ok(switzerland, 'la Suisse est dans le paquet');
  const vertices = france.polygons.flat(2).length;
  assert.ok(vertices > 100, `polygones complets : ${vertices} sommets`);
  assert.ok(
    france.polygons.length > 1,
    'les îles et enclaves restent des parties distinctes',
  );
  // Les coordonnées sont des couples lon/lat réels, pas un centroïde.
  const [lon, lat] = france.polygons[0][0][0];
  assert.ok(lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90);
  assert.ok(lat > 40 && lat < 52, 'la métropole est à sa latitude');
});

test('15 pays publiés : 15 pays coloriés, et le reste en gris', async () => {
  const published = [
    'AU', 'BR', 'GB', 'CA', 'UA', 'IE', 'CH', 'HK',
    'CL', 'AR', 'IL', 'US', 'NO', 'FR', 'DE',
  ];
  const shapes = await loadCountryShapes();
  const points = [];
  published.forEach((code, index) => {
    for (let copy = 0; copy <= index * 3; copy += 1) points.push(point(code));
  });
  const result = buildChoropleth({
    points,
    shapes,
    unit: 'points localisés',
    provenance: { source: 'ATLAS CKAN', license: 'Licences par source' },
  });
  assert.equal(result.covered, published.length);
  assert.ok(result.missing > 0);
  assert.equal(result.pointsUsed, points.length);
  assert.equal(result.countries.length, shapes.length);
  const colors = new Set(
    result.countries.filter((row) => row.hasValue).map((row) => row.color),
  );
  assert.ok(colors.size > 1, 'le dégradé utilise plusieurs classes');
  for (const bucket of result.buckets)
    assert.ok(bucket.from <= bucket.to, 'bornes lisibles');
  assert.equal(
    result.thresholds.length - 1,
    Math.min(CHOROPLETH_BUCKETS, new Set(points.map((p) => p.country)).size),
  );
});

test('sans aucune valeur pays, le choroplèthe est refusé, jamais inventé', () => {
  const result = buildChoropleth({ points: [], shapes: SHAPES });
  assert.equal(result.ok, false);
  assert.equal(result.covered, 0);
  assert.equal(choroplethLegend(result), null);
});

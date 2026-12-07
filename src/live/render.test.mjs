import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIVARIATE_COLORS,
  LIVE_FAMILY_COLORS,
  LIVE_RENDER_LIMIT,
  bivariateCell,
  bivariateClass,
  featureDetails,
  featureTitle,
  findPlottedFeature,
  histogramBins,
  liveLayerColor,
  measureCatalog,
  measureRange,
  measureUnit,
  measureValue,
  plottableFeatures,
  quantileBreaks,
} from './render.mjs';

const entry = {
  id: 'pegelonline',
  family: 'Météo et aléas',
  name: 'PegelOnline',
};

test('every catalogue family owns one accent colour', () => {
  const colors = Object.values(LIVE_FAMILY_COLORS);
  assert.equal(new Set(colors).size, colors.length);
  assert.equal(liveLayerColor(entry), LIVE_FAMILY_COLORS['Météo et aléas']);
  assert.match(liveLayerColor({ family: 'Inconnue' }), /^#[0-9a-f]{6}$/i);
});

test('only features with a real coordinate are drawable', () => {
  const plan = plottableFeatures({
    features: [
      { id: 'a', lat: 48.86, lon: 2.35 },
      { id: 'b', lat: null, lon: 2.35 },
      { id: 'c', lat: 95, lon: 2.35 },
      { id: 'd', lat: '51.2', lon: '6.7' },
    ],
  });
  assert.deepEqual(
    plan.points.map((point) => point.key),
    ['a', 'd'],
  );
  assert.equal(plan.total, 2);
  assert.equal(plan.truncated, false);
});

test('a merged snapshot is deduplicated and bounded', () => {
  const features = Array.from({ length: 7 }, (_, index) => ({
    id: index % 5 === 0 ? 'same' : `f-${index}`,
    lat: 10 + index,
    lon: 20 + index,
  }));
  const plan = plottableFeatures({ features }, { limit: 3 });
  assert.equal(plan.points.length, 3);
  assert.equal(new Set(plan.points.map((point) => point.key)).size, 3);
  assert.equal(plan.truncated, true);
  assert.ok(LIVE_RENDER_LIMIT > 100);
});

test('titles and details read the fields collectors publish', () => {
  const feature = {
    id: 'osem-1',
    lat: 27.2,
    lon: 94.1,
    at: '2026-12-02T03:06:00+09:00',
    props: {
      name: 'Dusty',
      sensors: 4,
      titles: 'PM2.5 · PM10',
      'PM2.5': 13.45,
      PM10: 13.45,
    },
  };
  assert.equal(featureTitle(entry, feature), 'Dusty');
  assert.deepEqual(featureDetails(entry, feature), [
    'PM2.5: 13.45',
    'PM10: 13.45',
  ]);
  assert.equal(featureTitle(entry, { id: 'x', props: {} }), 'x');
  assert.deepEqual(featureDetails(entry, { id: 'x', props: {} }), []);
});

test('a plotted entity key finds its feature back', () => {
  const snapshot = {
    features: [
      { id: 'a', lat: 48.86, lon: 2.35, props: { name: 'Paris' } },
      { id: 'b', lat: null, lon: 2.35 },
    ],
  };
  assert.equal(findPlottedFeature(snapshot, 'a').props.name, 'Paris');
  assert.equal(findPlottedFeature(snapshot, 'b'), null);
  assert.equal(findPlottedFeature(snapshot, ''), null);
});

test('weather and station fields become heat measures with units', () => {
  const points = [
    { props: { temperature: 4.2, precipitation: '0.4', clouds: 80 } },
    { props: { temperature: 18, precipitation: 2.6, clouds: '35' } },
    { props: { temperature: null, precipitation: 0, clouds: 12 } },
    { props: { name: 'no reading' } },
    { props: { lat: 48.8, lon: 2.3, id: 7, year: 2020 } },
  ];
  const catalog = measureCatalog(points);
  const byKey = Object.fromEntries(catalog.map((entry) => [entry.key, entry]));
  assert.equal(byKey.temperature.count, 2);
  assert.equal(byKey.temperature.min, 4.2);
  assert.equal(byKey.temperature.max, 18);
  assert.equal(byKey.temperature.label, 'Température');
  assert.equal(byKey.temperature.unit, '°C');
  assert.equal(byKey.precipitation.count, 3);
  assert.equal(byKey.precipitation.unit, 'mm');
  assert.equal(byKey.clouds.label, 'Couverture nuageuse');
  assert.equal(byKey.clouds.unit, '%');
  assert.equal(byKey.name, undefined);
  assert.equal(byKey.lat, undefined);
  assert.equal(byKey.lon, undefined);
  assert.equal(byKey.id, undefined);
  assert.equal(byKey.year, undefined);

  const range = measureRange(points, 'clouds');
  assert.equal(range.key, 'clouds');
  assert.equal(range.label, 'Couverture nuageuse');
  assert.equal(range.unit, '%');
  assert.equal(range.count, 3);
  assert.equal(range.min, 12);
  assert.equal(range.max, 80);
  assert.deepEqual(
    { from: range.bins[0].from, to: range.bins.at(-1).to },
    { from: 12, to: 80 },
  );
  assert.equal(
    range.bins.reduce((total, bin) => total + bin.count, 0),
    range.count,
  );
  assert.equal(measureRange(points, 'name'), null);
  assert.equal(measureValue({ value: 28.9, unit: 'deg C' }, 'value'), 28.9);
  assert.equal(measureUnit('value', { unit: 'deg C' }), 'deg C');
});

test('bivariate classes split readings at their own quantiles', () => {
  const breaks = quantileBreaks([1, 2, 3, 4, 5, 6, 7, 8, 9], 3);
  assert.deepEqual(breaks, [4, 7]);
  assert.equal(bivariateClass(4, breaks), 0);
  assert.equal(bivariateClass(5, breaks), 1);
  assert.equal(bivariateClass(8, breaks), 2);
  assert.equal(bivariateCell(0, 2), 2);
  assert.equal(bivariateCell(1, 1), 4);
  assert.equal(bivariateCell(2, 0), 6);
  assert.equal(bivariateCell(2, 2), 8);
  assert.equal(BIVARIATE_COLORS.length, 9);
  // A flat field has no spread: every reading falls in the first class, which
  // is honest — no invented threshold splits equal values.
  const flat = quantileBreaks([5, 5, 5], 3);
  assert.deepEqual(flat, [5, 5]);
  assert.equal(bivariateClass(5, flat), 0);
});

test('the measure catalog ships the distribution of every numeric field', () => {
  const features = [
    { props: { level: 1 } },
    { props: { level: 4 } },
    { props: { level: 9 } },
    { props: { ordinal: 1, severity: 'Serious', id: 'TIMS-1' } },
  ];
  const catalog = measureCatalog(features);
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].key, 'level');
  assert.equal(catalog[0].count, 3);
  assert.equal(catalog[0].bins.length, 8);
  assert.equal(
    catalog[0].bins.reduce((total, bin) => total + bin.count, 0),
    3,
  );
  // An ordering index is not a reading: a layer publishing only `ordinal` has
  // no numeric measure, which is what its card reports.
  assert.deepEqual(
    measureCatalog([{ props: { ordinal: 1, severity: 'Serious' } }]),
    [],
  );
});

test('a measure distribution bins exactly the readings of the range', () => {
  const features = [1, 2, 2, 3, 5, 8, 9].map((value) => ({ props: { value } }));
  const range = measureRange(features, 'value', { bins: 4 });
  assert.equal(range.count, 7);
  assert.equal(range.min, 1);
  assert.equal(range.max, 9);
  assert.equal(range.bins.length, 4);
  assert.equal(
    range.bins.reduce((total, bin) => total + bin.count, 0),
    7,
  );
  assert.deepEqual(range.bins.map((bin) => bin.count), [3, 1, 1, 2]);
  assert.equal(range.bins[0].from, 1);
  assert.equal(range.bins[0].to, 3);
  assert.equal(range.bins[3].to, 9);

  // A flat field is one bin holding every reading, not eight empty bins.
  const flat = measureRange(
    [5, 5, 5].map((value) => ({ props: { value } })),
    'value',
  );
  assert.deepEqual(
    { bins: flat.bins, count: flat.count },
    { bins: [{ from: 5, to: 5, count: 3 }], count: 3 },
  );

  assert.deepEqual(histogramBins([]), []);
  assert.equal(measureRange([{ props: {} }], 'value'), null);
});

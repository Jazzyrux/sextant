import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_FAMILY_COLORS,
  LIVE_RENDER_LIMIT,
  featureDetails,
  featureTitle,
  findPlottedFeature,
  liveLayerColor,
  measureCatalog,
  measureRange,
  measureUnit,
  measureValue,
  plottableFeatures,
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
  assert.deepEqual(range, {
    key: 'clouds',
    label: 'Couverture nuageuse',
    unit: '%',
    count: 3,
    min: 12,
    max: 80,
  });
  assert.equal(measureRange(points, 'name'), null);
  assert.equal(measureValue({ value: 28.9, unit: 'deg C' }, 'value'), 28.9);
  assert.equal(measureUnit('value', { unit: 'deg C' }), 'deg C');
});

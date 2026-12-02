import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_FAMILY_COLORS,
  LIVE_RENDER_LIMIT,
  featureDetails,
  featureTitle,
  findPlottedFeature,
  liveLayerColor,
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

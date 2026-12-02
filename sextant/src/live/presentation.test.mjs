import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterLiveSources,
  formatLiveCount,
  liveAgeText,
  liveDisplayModeLabel,
  liveFamilyCounts,
  liveGlyph,
  liveLayerRow,
  liveProtocolLabel,
  liveSourceCard,
  normalizeLiveDisplayMode,
  summarizeLiveLayers,
} from './presentation.mjs';

const pegel = {
  id: 'pegelonline',
  name: 'PegelOnline',
  family: 'Météo et aléas',
  protocol: 'http-json',
  region: 'DE',
  cadence: '15 min',
};

test('every layer presents the same row shape', () => {
  const row = liveLayerRow(pegel, { rendered: 1234, features: 2000 });
  assert.equal(row.glyph, liveGlyph('Météo et aléas'));
  assert.match(row.accent, /^#[0-9a-f]{6}$/i);
  assert.equal(row.countText, '1\u202f234');
  assert.match(row.detail, /2\u202f000 collectés · 1\u202f234 tracés/);
  assert.equal(row.mode, 'points');
  const heat = liveLayerRow(pegel, { displayMode: 'heat', rendered: 3 });
  assert.equal(heat.mode, 'heat');
  assert.equal(heat.detail, '3 tracés');
});

test('an unknown family still has one glyph and one accent', () => {
  assert.equal(liveGlyph('Inconnue'), liveGlyph(''));
  const card = liveSourceCard({ id: 'x', name: 'X', family: 'Inconnue' });
  assert.match(card.accent, /^#[0-9a-f]{6}$/i);
  assert.equal(card.facts.length, 4);
});

test('counts and ages read the same everywhere', () => {
  assert.equal(formatLiveCount(0), '0');
  assert.equal(formatLiveCount(13847), '13\u202f847');
  assert.equal(formatLiveCount(undefined), '0');
  assert.equal(liveAgeText(0), 'jamais');
  assert.equal(liveAgeText(1_000, 1_000), "à l'instant");
  assert.equal(liveAgeText(1_000, 31_000), 'il y a 30 s');
  assert.equal(liveAgeText(1_000, 121_000), 'il y a 2 min');
});

test('display modes stay inside the two representations', () => {
  assert.equal(normalizeLiveDisplayMode('heat'), 'heat');
  assert.equal(normalizeLiveDisplayMode('blob'), 'points');
  assert.equal(liveDisplayModeLabel('heat'), 'Chaleur');
  assert.equal(liveDisplayModeLabel(undefined), 'Points');
});

test('family, protocol and drawing filters compose', () => {
  const entries = [
    pegel,
    { ...pegel, id: 'tfl-road', family: 'Mobilité terrestre', group: null },
    {
      ...pegel,
      id: 'osem-1',
      group: 'live-air-sensors',
      family: "Qualité de l'air et des capteurs citoyens",
    },
  ];
  assert.equal(filterLiveSources(entries).length, 3);
  assert.equal(filterLiveSources(entries, { family: 'meteo' }).length, 1);
  assert.equal(filterLiveSources(entries, { protocol: 'http-json' }).length, 3);
  const drawn = new Set(['pegelonline', 'live-air-sensors']);
  assert.deepEqual(
    filterLiveSources(entries, { drawingOnly: true, drawnLayers: drawn }).map(
      (entry) => entry.id,
    ),
    ['pegelonline', 'osem-1'],
  );
});

test('counters sum every active layer and every drawn point', () => {
  const rows = [
    { id: 'a', family: 'Météo et aléas', enabled: true, count: 10 },
    { id: 'b', family: 'Météo et aléas', enabled: false, count: 5 },
    { id: 'c', family: 'Mobilité terrestre', enabled: true, count: 7 },
  ];
  assert.deepEqual(summarizeLiveLayers(rows, { sources: 13_847 }), {
    sources: 13_847,
    layers: 3,
    active: 2,
    points: 22,
    families: 2,
  });
});

test('family and protocol pickers count the registry', () => {
  const families = liveFamilyCounts([
    pegel,
    { ...pegel, id: 'b' },
    { ...pegel, id: 'c', family: 'Mobilité terrestre' },
  ]);
  assert.deepEqual(
    families.map((entry) => entry.family),
    ['Météo et aléas', 'Mobilité terrestre'],
  );
  assert.equal(families[0].count, 2);
  assert.equal(liveProtocolLabel('gtfs-rt'), 'GTFS-RT');
  assert.equal(liveProtocolLabel('mqtt'), 'MQTT');
  assert.equal(liveProtocolLabel('autre'), 'autre');
});

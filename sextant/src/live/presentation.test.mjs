import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterLiveSources,
  liveFamilyFreshness,
  liveHeatLegend,
  liveHeatMeasures,
  formatMeasureValue,
  livePointCard,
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

test('a clicked point opens the same card as the panel', () => {
  const entry = {
    ...pegel,
    region: 'DE',
    cadence: '15 min',
  };
  const card = livePointCard(entry, {
    key: 'b475386c',
    lat: 52.6,
    lon: 10.06,
    props: { longname: 'CELLE', W: '120', Q: '4.2' },
  });
  assert.equal(card.title, 'CELLE');
  assert.equal(card.id, 'pegelonline:b475386c');
  assert.equal(card.glyph, liveGlyph('Météo et aléas'));
  assert.deepEqual(
    card.facts.map((fact) => fact.label),
    ['Couche', 'Famille', 'Région', 'Cadence'],
  );
  assert.deepEqual(card.measures, [
    { label: 'W', value: '120' },
    { label: 'Q', value: '4.2' },
  ]);
  assert.deepEqual(card.coordinates, { lat: 52.6, lon: 10.06 });
  const blank = livePointCard(entry, { key: 'x', props: {} });
  assert.equal(blank.coordinates, null);
  assert.equal(blank.title, 'PegelOnline');
});

test('the heat legend follows the layers that actually draw', () => {
  assert.equal(liveHeatLegend([]).visible, false);
  const points = [
    { ...liveLayerRow(pegel, { rendered: 4 }), family: pegel.family },
  ];
  assert.equal(liveHeatLegend(points).visible, false);
  const heat = [
    {
      ...liveLayerRow(pegel, { rendered: 12, displayMode: 'heat' }),
      family: pegel.family,
    },
    {
      ...liveLayerRow(
        { ...pegel, id: 'tfl-cycles', family: 'Mobilité terrestre' },
        { rendered: 8, displayMode: 'heat' },
      ),
      family: 'Mobilité terrestre',
    },
  ];
  const legend = liveHeatLegend(heat);
  assert.equal(legend.visible, true);
  assert.equal(legend.points, 20);
  assert.equal(legend.layers, 2);
  assert.deepEqual(
    legend.families.map((family) => family.family),
    ['Météo et aléas', 'Mobilité terrestre'],
  );
  assert.deepEqual(
    legend.families.map((family) => family.points),
    [12, 8],
  );
  assert.equal(legend.accent, '#ffb46b');
  assert.equal(
    liveHeatLegend([heat[0]]).accent,
    liveLayerRow(pegel, {}).accent,
  );
});

test('freshness is the freshest datum of every active family', () => {
  const rows = [
    {
      ...liveLayerRow(pegel, { rendered: 3 }),
      family: 'Météo et aléas',
      enabled: true,
      lastUpdate: 1_000,
    },
    {
      ...liveLayerRow({ ...pegel, id: 'b' }, { rendered: 2 }),
      family: 'Météo et aléas',
      enabled: true,
      lastUpdate: 40_000,
    },
    {
      ...liveLayerRow({ ...pegel, id: 'c' }, { rendered: 9 }),
      family: 'Mobilité terrestre',
      enabled: true,
      lastUpdate: 5_000,
    },
    {
      ...liveLayerRow({ ...pegel, id: 'd' }, { rendered: 1 }),
      family: 'Inactive',
      enabled: false,
      lastUpdate: 1,
    },
  ];
  const freshness = liveFamilyFreshness(rows, 100_000);
  assert.deepEqual(
    freshness.map((entry) => entry.family),
    ['Météo et aléas', 'Mobilité terrestre'],
  );
  assert.equal(freshness[0].age, 'il y a 1 min');
  assert.equal(freshness[0].label, 'Météo');
  assert.equal(freshness[0].layers, 2);
  assert.equal(freshness[0].points, 5);
  assert.equal(liveFamilyFreshness([], 1).length, 0);
});

test('three families keep their own counts in the heat key', () => {
  const families = [
    'Météo et aléas',
    'Mobilité terrestre',
    'Observation terrestre',
  ];
  const rows = families.map((family, index) => ({
    ...liveLayerRow(
      { id: `layer-${index}`, name: `L${index}`, family },
      {
        rendered: (index + 1) * 10,
        displayMode: 'heat',
      },
    ),
    family,
  }));
  const legend = liveHeatLegend(rows);
  assert.equal(legend.families.length, 3);
  assert.deepEqual(
    legend.families.map((family) => family.points),
    [10, 20, 30],
  );
  assert.equal(legend.points, 60);
  assert.equal(legend.accent, '#ffb46b');
});

test('a chosen measure drives the heat key, not the point count', () => {
  const rows = [
    {
      ...liveLayerRow(
        { id: 'bikes', name: 'Vélos', family: 'Capacités et disponibilités' },
        {
          rendered: 200,
          displayMode: 'heat',
          measure: 'capacity',
          measures: [
            {
              key: 'capacity',
              label: 'Capacité',
              unit: 'places',
              count: 200,
              min: 3,
              max: 64,
            },
            {
              key: 'bikes',
              label: 'Vélos disponibles',
              unit: '',
              count: 180,
              min: 0,
              max: 40,
            },
          ],
          heatRange: {
            key: 'capacity',
            min: 3,
            max: 64,
            count: 200,
            unit: 'places',
          },
        },
      ),
      family: 'Capacités et disponibilités',
    },
  ];
  const options = liveHeatMeasures(rows);
  assert.deepEqual(
    options.map((entry) => entry.key),
    ['capacity', 'bikes'],
  );
  const legend = liveHeatLegend(rows, { measure: 'capacity' });
  assert.equal(legend.measure.label, 'Capacité');
  assert.equal(legend.measure.count, 200);
  assert.equal(legend.measure.minText, '3 places');
  assert.equal(legend.measure.maxText, '64 places');
  assert.match(legend.measure.caption, /200 valeurs publiées/);
  assert.equal(liveHeatLegend(rows).measure, null);

  const missing = liveHeatLegend(rows, { measure: 'precipitation' });
  assert.equal(missing.measure.count, 0);
  assert.equal(missing.measure.minText, '—');
  assert.match(missing.measure.caption, /Aucune valeur/);

  assert.equal(formatMeasureValue(0.4, 'mm'), '0.4 mm');
  assert.equal(formatMeasureValue(35, '%'), '35%');
});

test('two pure layers keep their own measure in a mixed heat key', () => {
  const rows = [
    {
      ...liveLayerRow(
        { id: 'smhi-obs', name: 'SMHI', family: 'Météo et aléas' },
        {
          rendered: 94,
          displayMode: 'heat',
          measure: 'cloud_cover',
          measures: [
            {
              key: 'cloud_cover',
              label: 'Couverture nuageuse',
              unit: '%',
              count: 94,
              min: 0,
              max: 100,
            },
          ],
          heatRange: {
            key: 'cloud_cover',
            min: 0,
            max: 100,
            count: 94,
            unit: '%',
          },
        },
      ),
      family: 'Météo et aléas',
    },
    {
      ...liveLayerRow(
        { id: 'imgw-hydro', name: 'IMGW', family: 'Météo et aléas' },
        {
          rendered: 890,
          displayMode: 'heat',
          measure: 'stan_wody',
          measures: [
            {
              key: 'stan_wody',
              label: "Niveau d'eau",
              unit: 'cm',
              count: 890,
              min: 4,
              max: 905,
            },
          ],
          heatRange: {
            key: 'stan_wody',
            min: 4,
            max: 905,
            count: 890,
            unit: 'cm',
          },
        },
      ),
      family: 'Météo et aléas',
    },
  ];
  const legend = liveHeatLegend(rows);
  assert.equal(legend.mixed, true);
  assert.equal(legend.measured, true);
  assert.deepEqual(legend.measures.sort(), ['cloud_cover', 'stan_wody']);
  assert.equal(legend.families.length, 2);
  assert.deepEqual(
    legend.families.map((family) => [family.measureLabel, family.points]),
    [
      ['Couverture nuageuse', 94],
      ["Niveau d'eau", 890],
    ],
  );
  assert.equal(legend.measure, null);

  const single = liveHeatLegend(rows, { measure: 'stan_wody' });
  assert.equal(single.measure.label, "Niveau d'eau");
  assert.equal(single.measure.count, 890);
  assert.equal(single.measure.minText, '4 cm');
  assert.equal(single.measure.maxText, '905 cm');
});

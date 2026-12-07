import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneLayerPlan } from '../scenes/scenePolicy.js';
import { bivariateDensityBins, bivariateDensityIndex } from './render.mjs';
import {
  filterLiveLayers,
  filterLiveSources,
  liveLayerFilterView,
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
  liveLayerCard,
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
  assert.equal(formatMeasureValue(-13.8, '°C'), '-13.8°C');
  assert.equal(formatMeasureValue(-14, '°C'), '-14°C');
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

/** The mixed field the panel filters must narrow: two measured heat layers, one points layer. */
function mixedFieldRows() {
  return [
    {
      ...liveLayerRow(
        { id: 'smhi-obs', name: 'SMHI', family: 'Météo et aléas' },
        {
          rendered: 94,
          displayMode: 'heat',
          measure: 'cloud_cover',
          measures: [
            { key: 'cloud_cover', label: 'Couverture nuageuse', unit: '%', count: 94, min: 0, max: 100 },
          ],
          heatRange: { key: 'cloud_cover', min: 0, max: 100, count: 94, unit: '%' },
        },
      ),
      family: 'Météo et aléas',
      enabled: true,
    },
    {
      ...liveLayerRow(
        { id: 'imgw-hydro', name: 'IMGW', family: 'Météo et aléas' },
        {
          rendered: 890,
          displayMode: 'heat',
          measure: 'stan_wody',
          measures: [
            { key: 'stan_wody', label: "Niveau d'eau", unit: 'cm', count: 890, min: 4, max: 905 },
          ],
          heatRange: { key: 'stan_wody', min: 4, max: 905, count: 890, unit: 'cm' },
        },
      ),
      family: 'Météo et aléas',
      enabled: true,
    },
    {
      ...liveLayerRow(
        { id: 'tfl-road', name: 'TfL Road', family: 'Mobilité terrestre' },
        { rendered: 108, displayMode: 'points' },
      ),
      family: 'Mobilité terrestre',
      enabled: true,
    },
  ];
}

test('layer filters narrow by representation, measure and domain', () => {
  const rows = mixedFieldRows();
  assert.equal(filterLiveLayers(rows).length, 3);
  assert.deepEqual(
    filterLiveLayers(rows, { mode: 'heat' }).map((row) => row.id),
    ['smhi-obs', 'imgw-hydro'],
  );
  assert.deepEqual(
    filterLiveLayers(rows, { mode: 'points' }).map((row) => row.id),
    ['tfl-road'],
  );
  assert.deepEqual(
    filterLiveLayers(rows, { measure: 'stan_wody' }).map((row) => row.id),
    ['imgw-hydro'],
  );
  assert.deepEqual(
    filterLiveLayers(rows, { family: 'mobilite' }).map((row) => row.id),
    ['tfl-road'],
  );
  assert.deepEqual(
    filterLiveLayers(rows, { mode: 'heat', family: 'meteo' }).length,
    2,
  );
  // A density heat layer carries no chosen measure: a measure filter hides it
  // rather than pretending density paints that field.
  const density = [
    {
      ...liveLayerRow(
        { id: 'density', name: 'Densité', family: 'Météo et aléas' },
        { rendered: 10, displayMode: 'heat', measure: '' },
      ),
      family: 'Météo et aléas',
      enabled: true,
    },
  ];
  assert.equal(filterLiveLayers(density, { measure: 'smhi' }).length, 0);
});

test('a layer card reads exactly what the row and the heat key read', () => {
  const rows = mixedFieldRows();
  const smhi = liveLayerCard(rows[0]);
  const legend = liveHeatLegend(rows, { measure: 'cloud_cover' });

  assert.equal(smhi.modeLabel, liveDisplayModeLabel(rows[0].mode));
  assert.equal(smhi.volume, rows[0].count);
  assert.equal(smhi.volumeText, rows[0].countText);
  assert.equal(smhi.volumeLabel, 'points tracés');
  assert.equal(smhi.measureKey, rows[0].measure);
  assert.equal(smhi.measureLabel, 'Couverture nuageuse');
  assert.equal(smhi.range.minText, legend.measure.minText);
  assert.equal(smhi.range.maxText, legend.measure.maxText);
  assert.equal(smhi.rangeText, '0% – 100%');
  assert.deepEqual(
    smhi.measures.map((measure) => measure.key),
    ['cloud_cover'],
  );

  const tfl = liveLayerCard(rows[2]);
  assert.equal(tfl.mode, 'points');
  assert.equal(tfl.volumeLabel, 'points tracés');
  assert.equal(tfl.measureLabel, 'Pas de mesure numérique');
  assert.equal(tfl.range, null);
  assert.equal(tfl.rangeText, '—');
  // The fixture publishes no numeric field: explicit empty state, no numbers.
  assert.equal(tfl.histogram, null);
  assert.equal(tfl.noMeasure, true);

  const density = liveLayerCard({
    ...liveLayerRow(
      { id: 'density', name: 'Densité', family: 'Météo et aléas' },
      { rendered: 10, displayMode: 'heat', measure: '' },
    ),
    family: 'Météo et aléas',
    enabled: true,
  });
  assert.equal(density.measureLabel, 'Densité de points');
  assert.equal(density.rangeText, 'Densité relative');
  assert.equal(density.histogram, null);
  assert.equal(density.noMeasure, true);
});

test('every representation shows the distribution of its numeric field', () => {
  const measurement = {
    key: 'level',
    label: "Niveau d'eau",
    unit: 'cm',
    count: 4,
    min: 1,
    max: 9,
    bins: [
      { from: 1, to: 3, count: 1 },
      { from: 3, to: 5, count: 2 },
      { from: 5, to: 7, count: 0 },
      { from: 7, to: 9, count: 1 },
    ],
  };
  const points = liveLayerCard({
    ...liveLayerRow(
      { id: 'pegel', name: 'Pegel', family: 'Météo et aléas' },
      { rendered: 4, displayMode: 'points', measures: [measurement] },
    ),
    family: 'Météo et aléas',
    enabled: true,
  });
  assert.equal(points.mode, 'points');
  assert.equal(points.histogram.label, "Niveau d'eau");
  assert.equal(points.histogram.countText, '4');
  assert.equal(points.histogram.minText, '1 cm');
  assert.equal(points.histogram.maxText, '9 cm');
  assert.deepEqual(points.histogram.bins.map((bin) => bin.count), [1, 2, 0, 1]);
  assert.equal(points.noMeasure, false);
  // The summary names the field the distribution is drawn from, so a points
  // layer with a numeric field no longer reads as "no measure".
  assert.equal(points.measureLabel, "Niveau d'eau");
  assert.equal(points.rangeText, '1 cm – 9 cm');

  const density = liveLayerCard({
    ...liveLayerRow(
      { id: 'density', name: 'Densité', family: 'Météo et aléas' },
      { rendered: 4, displayMode: 'heat', measure: '', measures: [measurement] },
    ),
    family: 'Météo et aléas',
    enabled: true,
  });
  assert.equal(density.measureLabel, "Niveau d'eau");
  assert.equal(density.rangeText, '1 cm – 9 cm');
  assert.equal(density.histogram.label, "Niveau d'eau");
  assert.deepEqual(density.histogram.bins.map((bin) => bin.count), [1, 2, 0, 1]);
  assert.equal(density.histogram.count, 4);
});

test('a filtered view never mutates the rows it hides', () => {
  const rows = mixedFieldRows();
  const before = rows.map((row) => ({ ...row }));
  const full = summarizeLiveLayers(rows, { sources: 13_847 });
  const fullLegend = liveHeatLegend(rows);

  const heat = liveLayerFilterView(rows, { mode: 'heat' }, { sources: 13_847 });
  assert.equal(heat.active, true);
  assert.deepEqual(heat.rows.map((row) => row.id), ['smhi-obs', 'imgw-hydro']);
  assert.deepEqual(heat.hiddenIds, ['tfl-road']);
  assert.equal(heat.counters.active, 2);
  assert.equal(heat.counters.points, 984);
  assert.equal(heat.counters.layers, 3);
  assert.deepEqual(heat.legend.measures.sort(), ['cloud_cover', 'stan_wody']);

  const cloud = liveLayerFilterView(
    rows,
    { mode: 'heat', measure: 'cloud_cover' },
    { sources: 13_847 },
  );
  assert.deepEqual(cloud.hiddenIds, ['imgw-hydro', 'tfl-road']);
  assert.equal(cloud.counters.active, 1);
  assert.equal(cloud.counters.points, 94);
  assert.deepEqual(cloud.legend.measures, ['cloud_cover']);

  // Hidden rows kept their enabled flag, representation and measure: the
  // filter is a view, so nothing here is rewritten.
  assert.deepEqual(rows, before);
  for (const row of rows) {
    assert.equal(row.enabled, true);
    assert.equal(typeof row.mode, 'string');
  }

  // Clearing every filter is exactly the pre-filter view, in the same frame.
  const cleared = liveLayerFilterView(rows, {}, { sources: 13_847 });
  assert.equal(cleared.active, false);
  assert.deepEqual(cleared.hiddenIds, []);
  assert.deepEqual(cleared.counters, full);
  assert.deepEqual(cleared.legend.measures.sort(), fullLegend.measures.sort());
});

test('a preset captured under a filter equals the control without one', () => {
  const rows = mixedFieldRows();
  const shotLayers = (source) =>
    Object.fromEntries(
      source.map((row) => [
        row.id,
        {
          enabled: row.enabled,
          params: { displayMode: row.mode, heatMeasure: row.measure },
        },
      ]),
    );

  // Capture reads layer state (all rows). A live filter only changes what is
  // drawn and listed; it must not change what the shot records.
  const control = shotLayers(rows);
  const view = liveLayerFilterView(
    rows,
    { mode: 'heat', measure: 'cloud_cover' },
    { sources: 0 },
  );
  const underFilter = shotLayers(rows);

  assert.deepEqual(underFilter, control);
  assert.equal(Object.keys(underFilter).length, 3);
  assert.deepEqual(view.hiddenIds, ['imgw-hydro', 'tfl-road']);
  assert.equal(view.counters.active, 1);

  // The failure this pins: capturing from the filtered view instead of layer
  // state would write one layer and silently drop two, filter or not.
  const broken = shotLayers(view.rows);
  assert.notDeepEqual(broken, control);
  assert.equal(Object.keys(broken).length, 1);
  assert.equal(control['imgw-hydro'].params.heatMeasure, 'stan_wody');
});

test('the filtered view is deterministic across repeated evaluations', () => {
  const rows = mixedFieldRows();
  const first = liveLayerFilterView(rows, { family: 'meteo' }, { sources: 1 });
  const second = liveLayerFilterView(rows, { family: 'meteo' }, { sources: 1 });
  assert.deepEqual(first.counters, second.counters);
  assert.deepEqual(first.hiddenIds, second.hiddenIds);
  assert.deepEqual(
    first.legend.families.map((family) => family.points),
    second.legend.families.map((family) => family.points),
  );
  assert.deepEqual(
    liveLayerFilterView(rows, { mode: 'points' }, { sources: 1 }).hiddenIds,
    ['smhi-obs', 'imgw-hydro'],
  );
});

test('a shot captured under an active filter keeps every measured layer', () => {
  const rows = mixedFieldRows();
  // The filter is active while the operator captures; layer state is read from
  // the layers themselves (never from the filtered list), so the shot carries
  // both heat measures and the points layer.
  liveLayerFilterView(rows, { mode: 'heat' }, { sources: 0 });
  const captured = {
    'smhi-obs': { enabled: true, params: { displayMode: 'heat', heatMeasure: 'cloud_cover' } },
    'imgw-hydro': { enabled: true, params: { displayMode: 'heat', heatMeasure: 'stan_wody' } },
    'tfl-road': { enabled: true, params: { displayMode: 'points', heatMeasure: '' } },
  };
  const plan = sceneLayerPlan(captured, new Set(Object.keys(captured)));
  assert.deepEqual(plan, [
    { id: 'smhi-obs', enabled: true, params: { displayMode: 'heat', heatMeasure: 'cloud_cover' } },
    { id: 'imgw-hydro', enabled: true, params: { displayMode: 'heat', heatMeasure: 'stan_wody' } },
    { id: 'tfl-road', enabled: true, params: { displayMode: 'points', heatMeasure: '' } },
  ]);
});

test('a card turns the heat range into the same distribution the key publishes', () => {
  const row = mixedFieldRows()[0];
  const withBins = {
    ...row,
    heatRange: {
      ...row.heatRange,
      bins: [
        { from: 0, to: 25, count: 10 },
        { from: 25, to: 50, count: 30 },
        { from: 50, to: 75, count: 52 },
        { from: 75, to: 100, count: 2 },
      ],
    },
  };
  const card = liveLayerCard(withBins);
  assert.equal(card.histogram.count, 94);
  assert.equal(card.histogram.countText, '94');
  assert.equal(card.histogram.minText, card.range.minText);
  assert.equal(card.histogram.maxText, card.range.maxText);
  assert.equal(card.histogram.maxCount, 52);
  assert.deepEqual(card.histogram.bins.map((bin) => bin.count), [10, 30, 52, 2]);
  assert.deepEqual(card.histogram.bins.map((bin) => bin.share), [19, 58, 100, 4]);
  assert.equal(
    card.histogram.bins.reduce((total, bin) => total + bin.count, 0),
    card.range.count,
  );
  assert.equal(card.histogram.bins[1].fromText, '25%');
  assert.equal(card.histogram.bins[0].fromText, card.range.minText);
  assert.equal(card.histogram.bins.at(-1).toText, card.range.maxText);
  for (let index = 1; index < card.histogram.bins.length; index += 1) {
    // Each bar exposes the exact interval it counted: no gap, no overlap.
    assert.equal(
      card.histogram.bins[index].from,
      card.histogram.bins[index - 1].to,
    );
  }

  // No measured heat key (points mode or density) means no distribution.
  assert.equal(liveLayerCard(mixedFieldRows()[2]).histogram, null);
  const density = liveLayerCard({
    ...liveLayerRow(
      { id: 'density', name: 'Densité', family: 'Météo et aléas' },
      { rendered: 10, displayMode: 'heat', measure: '' },
    ),
    family: 'Météo et aléas',
    enabled: true,
  });
  assert.equal(density.histogram, null);
});

test('cards follow a measure change and a disabled layer', () => {
  const rows = mixedFieldRows();
  const imgw = rows[1];
  const switched = liveLayerCard({
    ...imgw,
    mode: 'points',
    measure: '',
    measures: imgw.measures,
    heatRange: null,
  });
  assert.equal(switched.modeLabel, 'Points');
  assert.equal(switched.rangeText, '—');

  const off = liveLayerCard({ ...rows[0], enabled: false });
  assert.equal(off.enabled, false);
  assert.equal(off.volumeText, rows[0].countText);
});

test('density bins split the real range into six equal explicit bins', () => {
  const bins = bivariateDensityBins(-14, 8, 6);
  assert.equal(bins.length, 6);
  assert.equal(bins[0].from, -14);
  assert.equal(bins[5].to, 8);
  assert.equal(bins[1].from, bins[0].to);
  assert.equal(bivariateDensityIndex(-14, -14, 8), 0);
  assert.equal(bivariateDensityIndex(8, -14, 8), 5);
  assert.equal(bivariateDensityIndex(0, -14, 8), 3);
  assert.equal(bivariateDensityIndex(null, -14, 8), -1);
});

test('a crossing legend sums the real cells and follows the filter', () => {
  const counts = [1, 2, 3, 0, 0, 0, 4, 5, 6];
  const densityCounts = Array.from({ length: 36 }, () => 0);
  counts.forEach((count, index) => {
    densityCounts[index] = count;
  });
  const bivariate = {
    keyA: 'gdp',
    keyB: 'businesses',
    labelA: 'PIB',
    labelB: 'Entreprises',
    unitA: '€',
    unitB: '',
    minA: 0,
    maxA: 100,
    minB: 0,
    maxB: 10,
    breaksA: [33, 66],
    breaksB: [3, 6],
    counts,
    total: counts.reduce((total, count) => total + count, 0),
    density: {
      size: 6,
      counts: densityCounts,
      binsA: bivariateDensityBins(0, 100, 6),
      binsB: bivariateDensityBins(0, 10, 6),
    },
  };
  const row = {
    ...liveLayerRow(pegel, {
      rendered: bivariate.total,
      displayMode: 'heat',
      measure: 'gdp',
      measureB: 'businesses',
      measures: [
        { key: 'gdp', label: 'PIB', unit: '€', count: 21, min: 0, max: 100 },
        {
          key: 'businesses',
          label: 'Entreprises',
          unit: '',
          count: 21,
          min: 0,
          max: 10,
        },
      ],
      heatRange: { key: 'gdp', label: 'PIB', unit: '€', count: 21, min: 0, max: 100 },
      heatRangeB: {
        key: 'businesses',
        label: 'Entreprises',
        unit: '',
        count: 21,
        min: 0,
        max: 10,
      },
      bivariate,
    }),
    enabled: true,
  };
  const legend = liveLayerFilterView(
    [row],
    {},
    { measure: 'gdp', measureB: 'businesses' },
  ).legend;
  assert.equal(legend.bivariate.total, 21);
  assert.deepEqual(legend.bivariate.counts, counts);
  assert.deepEqual(
    legend.bivariate.corners.map((cell) => cell.count),
    [1, 3, 4, 6],
  );
  assert.equal(
    legend.bivariate.cells[8].label,
    'PIB (élevé) · Entreprises (élevé)',
  );
  assert.match(legend.bivariate.cells[0].aLabel, /Faible/);
  assert.equal(legend.bivariate.cells[8].color, legend.bivariate.colors[8]);
  assert.equal(legend.bivariate.density.size, 6);
  assert.equal(legend.bivariate.density.cells.length, 36);
  assert.equal(legend.bivariate.density.total, 21);
  assert.equal(legend.bivariate.density.reconciles, true);
  assert.equal(
    legend.bivariate.density.counts.reduce((sum, count) => sum + count, 0),
    legend.bivariate.total,
  );
  assert.equal(legend.bivariate.density.cells[0].count, 1);
  assert.equal(legend.bivariate.density.cells[8].count, 6);
  assert.match(legend.bivariate.density.cells[0].label, /PIB 0 €–16.7 €/);

  // A filter that excludes the layer leaves no crossing: the legend falls back
  // to the plain mono-measure key instead of keeping stale cell counts.
  const filtered = liveLayerFilterView(
    [row],
    { measure: 'cloud_cover' },
    { measure: 'gdp', measureB: 'businesses' },
  ).legend;
  assert.equal(filtered.bivariate, null);
  assert.equal(filtered.crossingUnavailable, true);

  // One measure only restores the gradient key.
  const mono = liveLayerFilterView(
    [row],
    {},
    { measure: 'gdp', measureB: '' },
  ).legend;
  assert.equal(mono.bivariate, null);
  assert.equal(mono.crossingUnavailable, false);
  assert.equal(mono.measure.key, 'gdp');
});

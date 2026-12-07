// Per-layer heat measure + representation (layerDisplay) must survive the
// scene/preset paths: a captured shot, a project exported to JSON and imported
// back, and the plan a LOAD hands to restoreLayerState.
//
// The live layer publishes `displayMode`/`heatMeasure` from getParams(), so the
// capture side is generic; the risk lives in the boundaries that filter what a
// shot may carry (sceneLayerPlan strips tracking keys) and in project
// normalization, which is the only thing an imported preset passes through.
// These pins fail if either starts dropping or defaulting those keys.
import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeProject } from './project.js';
import { SCENE_TRACKING_PARAM_KEYS, sceneLayerPlan } from './scenePolicy.js';

const LAYER_IDS = ['smhi-obs', 'imgw-hydro', 'tfl-road'];

/** The shot layer snapshot captureShot() writes for two heat layers + one points layer. */
function capturedLayers() {
  return {
    'smhi-obs': {
      enabled: true,
      params: { displayMode: 'heat', heatMeasure: 'cloud_cover' },
    },
    'imgw-hydro': {
      enabled: true,
      params: { displayMode: 'heat', heatMeasure: 'stan_wody' },
    },
    'tfl-road': {
      enabled: true,
      params: { displayMode: 'points', heatMeasure: '' },
    },
  };
}

function projectWith(layers) {
  return {
    version: 6,
    scenes: [
      {
        id: 'preset-display',
        title: 'Preset Display',
        shots: [{ id: 'shot-display', title: 'Shot display', layers }],
      },
    ],
  };
}

/** What EXPORT writes and IMPORT reads: the project, JSON-encoded, then normalized. */
function throughExportImport(layers) {
  const exported = JSON.stringify(projectWith(layers));
  return normalizeProject(JSON.parse(exported));
}

test('an exported project keeps each layer’s measure and representation', () => {
  const project = throughExportImport(capturedLayers());
  const shot = project.scenes[0].shots[0];

  assert.deepEqual(
    Object.fromEntries(
      LAYER_IDS.map((id) => [id, shot.layers[id].params]),
    ),
    {
      'smhi-obs': { displayMode: 'heat', heatMeasure: 'cloud_cover' },
      'imgw-hydro': { displayMode: 'heat', heatMeasure: 'stan_wody' },
      'tfl-road': { displayMode: 'points', heatMeasure: '' },
    },
  );
});

test('a JSON export carries both measures verbatim', () => {
  const serialized = JSON.stringify(throughExportImport(capturedLayers()));
  assert.match(serialized, /"heatMeasure":"cloud_cover"/);
  assert.match(serialized, /"heatMeasure":"stan_wody"/);
  assert.match(serialized, /"displayMode":"points"/);
});

test('an imported preset plans the same params for restoreLayerState', () => {
  const project = throughExportImport(capturedLayers());
  const shot = project.scenes[0].shots[0];
  const plan = sceneLayerPlan(shot.layers, new Set(LAYER_IDS));

  assert.deepEqual(plan, [
    { id: 'smhi-obs', enabled: true, params: { displayMode: 'heat', heatMeasure: 'cloud_cover' } },
    { id: 'imgw-hydro', enabled: true, params: { displayMode: 'heat', heatMeasure: 'stan_wody' } },
    { id: 'tfl-road', enabled: true, params: { displayMode: 'points', heatMeasure: '' } },
  ]);
});

test('tracking params are stripped without touching the display params', () => {
  const layers = capturedLayers();
  const trackingKey = SCENE_TRACKING_PARAM_KEYS[0];
  layers['smhi-obs'].params[trackingKey] = 'follow-42';

  const plan = sceneLayerPlan(throughExportImport(layers).scenes[0].shots[0].layers, new Set(LAYER_IDS));
  const smhi = plan.find((entry) => entry.id === 'smhi-obs');

  assert.deepEqual(smhi.params, {
    displayMode: 'heat',
    heatMeasure: 'cloud_cover',
  });
});

test('a shot captured before per-layer display existed plans no injected default', () => {
  // Older presets carry a layer with unrelated params and no display keys. A
  // restore must leave the layer's own defaults alone, not force heat/density.
  const plan = sceneLayerPlan(
    { flights: { enabled: true, params: { catalog: 'dense' } } },
    new Set(['flights']),
  );

  assert.deepEqual(plan, [
    { id: 'flights', enabled: true, params: { catalog: 'dense' } },
  ]);
  assert.ok(!('displayMode' in plan[0].params));
  assert.ok(!('heatMeasure' in plan[0].params));
});

test('a bivariate pair survives export, import and the restore plan', () => {
  const layers = capturedLayers();
  layers['smhi-obs'].params.heatMeasureB = 'temperature';
  const project = throughExportImport(layers);
  const shot = project.scenes[0].shots[0];
  assert.equal(shot.layers['smhi-obs'].params.heatMeasureB, 'temperature');
  const serialized = JSON.stringify(project);
  assert.match(serialized, /"heatMeasureB":"temperature"/);

  const plan = sceneLayerPlan(shot.layers, new Set(LAYER_IDS));
  const smhi = plan.find((entry) => entry.id === 'smhi-obs');
  assert.deepEqual(smhi.params, {
    displayMode: 'heat',
    heatMeasure: 'cloud_cover',
    heatMeasureB: 'temperature',
  });
});

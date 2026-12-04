import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cameraSourceMap,
  cctvCameraSources,
  cctvCameraStatusSummary,
  filterCctvOptions,
  normalizeCameraText,
  readCctvCameras,
} from './cameraFilter.js';

const OPTIONS = [
  { value: 'a', label: 'Austin · Congress Ave' },
  { value: 'b', label: 'Austin · 6th Street' },
  { value: 'c', label: 'Montréal · Rue Sainte-Catherine' },
];

test('search text folds case and diacritics', () => {
  assert.equal(normalizeCameraText('  Montréal  '), 'montreal');
  assert.equal(normalizeCameraText(null), '');
  assert.equal(normalizeCameraText(undefined), '');
});

test('a camera source map keeps the declared source label per camera', () => {
  const sources = cameraSourceMap([
    { id: 'a', sourceLabel: 'Austin Open Data' },
    { id: 'b', provider: 'Quebec MTQ' },
    { id: 'c' },
    { sourceLabel: 'no id' },
  ]);
  assert.equal(sources.get('a'), 'Austin Open Data');
  assert.equal(sources.get('b'), 'Quebec MTQ');
  assert.equal(sources.has('c'), false);
  assert.equal(cameraSourceMap(null).size, 0);
});

test('source labels are unique and sorted', () => {
  const sources = cameraSourceMap([
    { id: 'a', sourceLabel: 'Austin Open Data' },
    { id: 'b', sourceLabel: 'Austin Open Data' },
    { id: 'c', sourceLabel: 'Quebec MTQ' },
  ]);
  assert.deepEqual(cctvCameraSources(OPTIONS, sources), [
    'Austin Open Data',
    'Quebec MTQ',
  ]);
  assert.deepEqual(cctvCameraSources(OPTIONS, null), []);
  assert.deepEqual(cctvCameraSources(null, sources), []);
});

test('every search term must match the label', () => {
  assert.deepEqual(
    filterCctvOptions(OPTIONS, { query: 'austin' }).map((o) => o.value),
    ['a', 'b'],
  );
  assert.deepEqual(
    filterCctvOptions(OPTIONS, { query: 'austin 6th' }).map((o) => o.value),
    ['b'],
  );
  assert.deepEqual(
    filterCctvOptions(OPTIONS, { query: 'montreal' }).map((o) => o.value),
    ['c'],
  );
  assert.deepEqual(filterCctvOptions(OPTIONS, { query: 'nowhere' }), []);
  assert.deepEqual(filterCctvOptions(OPTIONS, {}).length, 3);
});

test('the source filter composes with the search terms', () => {
  const sources = cameraSourceMap([
    { id: 'a', sourceLabel: 'Austin Open Data' },
    { id: 'b', sourceLabel: 'Texas DOT' },
    { id: 'c', sourceLabel: 'Quebec MTQ' },
  ]);
  const austinOnly = filterCctvOptions(OPTIONS, {
    query: 'austin',
    source: 'Texas DOT',
    sources,
  });
  assert.deepEqual(
    austinOnly.map((o) => o.value),
    ['b'],
  );
  assert.deepEqual(
    filterCctvOptions(OPTIONS, { source: 'Quebec MTQ', sources }).map(
      (o) => o.value,
    ),
    ['c'],
  );
  // Without camera records the source filter cannot match anything.
  assert.deepEqual(filterCctvOptions(OPTIONS, { source: 'Quebec MTQ' }), []);
});

test('the active camera survives a filter that hides it', () => {
  const kept = filterCctvOptions(OPTIONS, {
    query: 'congress',
    keepValue: 'b',
  });
  assert.deepEqual(
    kept.map((o) => o.value),
    ['b', 'a'],
  );
  assert.equal(kept[0].label, 'Austin · 6th Street');
  // An unknown keep value is not invented.
  assert.deepEqual(
    filterCctvOptions(OPTIONS, { query: 'congress', keepValue: 'zz' }).map(
      (o) => o.value,
    ),
    ['a'],
  );
});

test('the status summary counts declared successes and explicit failures', () => {
  assert.deepEqual(cctvCameraStatusSummary(undefined), {
    total: 0,
    ok: 0,
    failed: 0,
  });
  const summary = cctvCameraStatusSummary([
    { id: 'a', sourceStatus: 'ok' },
    { id: 'b', sourceStatus: 'OK' },
    { id: 'c', sourceStatus: 'degraded' },
    { id: 'd', sourceStatus: 'unavailable' },
    { id: 'e', sourceStatus: 'error' },
    { id: 'f' },
  ]);
  assert.deepEqual(summary, { total: 6, ok: 2, failed: 3 });
});

test('camera records are read defensively from the debug handle', () => {
  assert.deepEqual(readCctvCameras(null), []);
  assert.deepEqual(readCctvCameras({}), []);
  const cameras = [{ id: 'a', sourceStatus: 'ok' }];
  assert.deepEqual(
    readCctvCameras({
      dataManager: {
        layers: {
          get: (id) =>
            id === 'cctv'
              ? { module: { getUIState: () => ({ cameraIndex: cameras }) } }
              : null,
        },
      },
    }),
    cameras,
  );
  assert.deepEqual(
    readCctvCameras({
      dataManager: {
        layers: { get: () => ({ module: { getUIState: () => ({}) } }) },
      },
    }),
    [],
  );
});

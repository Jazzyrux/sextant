import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_FAMILIES,
  LIVE_LAYER_COUNT,
  LIVE_SOURCE_COUNT,
  LIVE_SOURCES,
  confirmedLiveSources,
  keylessLiveSources,
  liveSource,
  plottableLiveSources,
  searchLiveSources,
  summarizeLiveSources,
  validateLiveSources,
} from './registry.mjs';

test('every live source is structurally valid', () => {
  assert.ok(LIVE_SOURCES.length >= 40, `rows: ${LIVE_SOURCES.length}`);
  assert.deepEqual(validateLiveSources(), []);
  assert.equal(
    new Set(LIVE_SOURCES.map((entry) => entry.id)).size,
    LIVE_SOURCES.length,
  );
});

test('each row carries what a layer needs', () => {
  for (const entry of LIVE_SOURCES) {
    assert.ok(LIVE_FAMILIES.includes(entry.family), entry.id);
    assert.match(entry.url, /^(https|wss|mqtts):\/\//, entry.id);
    assert.ok(entry.logic.length > 10, entry.id);
    assert.ok(entry.geom.length > 0, entry.id);
    assert.ok(entry.updateIntervalMs >= 5_000, entry.id);
  }
});

test('only an observed success is a confirmed source', () => {
  const confirmed = confirmedLiveSources();
  assert.ok(confirmed.length >= 40, `confirmed: ${confirmed.length}`);
  for (const entry of confirmed) assert.equal(entry.probe.ok, true, entry.id);
  const refused = LIVE_SOURCES.filter(
    (entry) => entry.probe && !entry.probe.ok,
  );
  for (const entry of refused)
    assert.ok(
      entry.probe.status === 401 || entry.probe.status === 403,
      entry.id,
    );
});

test('keyless rows never name a secret, keyed rows always do', () => {
  for (const entry of keylessLiveSources())
    assert.equal(entry.auth_env, null, entry.id);
  for (const entry of LIVE_SOURCES.filter((row) => row.needsKey))
    assert.match(entry.auth_env, /^[A-Z0-9_]+$/, entry.id);
});

test('an unknown id throws instead of returning undefined', () => {
  assert.throws(() => liveSource('nope'), /Unknown live source/);
  assert.equal(liveSource('pegelonline').protocol, 'http-json');
});

test('plottable rows exclude pure series and the summary counts agree', () => {
  assert.ok(plottableLiveSources().length > 30);
  const summary = summarizeLiveSources();
  assert.equal(summary.total, LIVE_SOURCES.length);
  assert.equal(
    Object.values(summary.byFamily).reduce((sum, count) => sum + count, 0),
    summary.total,
  );
  assert.equal(summary.confirmed, confirmedLiveSources().length);
});

test('the explorer searches every live source, not only the sensors', () => {
  assert.equal(LIVE_SOURCE_COUNT, LIVE_SOURCES.length);
  assert.ok(LIVE_LAYER_COUNT >= 40, `layers: ${LIVE_LAYER_COUNT}`);
  const feed = searchLiveSources('pegelonline');
  assert.equal(feed[0].id, 'pegelonline');
  const late = searchLiveSources('6b0ebe995110600009c593bb');
  assert.equal(late.length, 1);
  assert.equal(late[0].id, 'osem-6b0ebe995110600009c593bb');
  assert.equal(searchLiveSources('', { limit: 5 }).length, 5);
  assert.equal(searchLiveSources('jma', { limit: 3 }).length, 3);
});

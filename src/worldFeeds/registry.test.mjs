import { test } from 'node:test';
import assert from 'node:assert/strict';

import measurements from './measurements.json' with { type: 'json' };
import {
  MEASURED_AT,
  WORLD_FEEDS,
  WORLD_LAYERS,
  catalogueSummary,
  isReadable,
  publicCatalogue,
  worldEntry,
} from './registry.mjs';

test('the catalogue keeps every layer and feed of the source, once', () => {
  assert.equal(WORLD_LAYERS.length, 63);
  assert.equal(WORLD_FEEDS.length, 1005);
  assert.equal(new Set(WORLD_LAYERS.map((entry) => entry.id)).size, 63);
  assert.equal(new Set(WORLD_FEEDS.map((entry) => entry.id)).size, 1005);
  assert.equal(new Set(WORLD_FEEDS.map((entry) => entry.url)).size, 1005);
});

test('every layer carries a measured verdict, so none states an unmeasured state', () => {
  assert.equal(Object.keys(measurements.layers).length, 63);
  for (const entry of WORLD_LAYERS)
    assert.ok(measurements.layers[entry.id], `${entry.id}: pas de releve mesure`);
});

test('every entry names its source, provider, attribution and licence', () => {
  for (const entry of [...WORLD_LAYERS, ...WORLD_FEEDS]) {
    assert.ok(entry.id, `${entry.id}: id`);
    assert.ok(entry.label || entry.name, `${entry.id}: label`);
    assert.ok(entry.category, `${entry.id}: category`);
    assert.ok(entry.provider, `${entry.id}: provider`);
    assert.ok(entry.attribution, `${entry.id}: attribution`);
    assert.ok(entry.license, `${entry.id}: licence`);
    assert.ok(
      ['live', 'key', 'unavailable'].includes(entry.access),
      `${entry.id}: access`,
    );
  }
});

test('a keyed or unreachable entry says why, in words, and a live one does not', () => {
  for (const entry of WORLD_LAYERS.filter((row) => row.access !== 'live')) {
    assert.equal(typeof entry.reason, 'string', `${entry.id}: reason`);
    assert.ok(entry.reason.length > 10, `${entry.id}: reason is explicit`);
  }
  for (const entry of WORLD_LAYERS.filter((row) => row.access === 'live'))
    assert.equal(entry.reason, undefined, `${entry.id}: une couche lue n'a pas de raison`);
});

test('a readable layer declares a public address and a reader', () => {
  for (const entry of WORLD_LAYERS.filter((row) => row.access === 'live')) {
    assert.match(entry.sourceUrl, /^https:\/\//, `${entry.id}: url`);
    assert.ok(entry.reader, `${entry.id}: reader`);
    assert.ok(isReadable(entry), `${entry.id}: lisible`);
  }
});

test('a multi-source layer names the role of each address', () => {
  for (const entry of WORLD_LAYERS.filter((row) => row.sources)) {
    assert.ok(entry.sources.length > 1, `${entry.id}: sources`);
    assert.equal(
      new Set(entry.sources.map((source) => source.role)).size,
      entry.sources.length,
      `${entry.id}: roles distincts`,
    );
    for (const source of entry.sources)
      assert.match(source.url, /^https:\/\//, `${entry.id}: url de ${source.role}`);
  }
});

test('summary counts derive from the measured rows', () => {
  const summary = catalogueSummary();
  assert.equal(summary.layers, 63);
  assert.equal(summary.feeds, 1005);
  assert.equal(
    summary.liveLayers + summary.keyLayers + summary.unavailableLayers,
    63,
  );
  assert.equal(summary.liveLayers, 12);
  assert.equal(summary.keyLayers, 10);
  assert.equal(summary.measuredAt, MEASURED_AT);
});

test('the four layers the brief names as key-gated stay key-gated', () => {
  for (const id of ['ais', 'live-tankers', 'fires', 'ucdp-events']) {
    const entry = worldEntry(id);
    assert.equal(entry.access, 'key', id);
    assert.equal(isReadable(entry), false, id);
  }
});

test('the served catalogue carries no reader internals', () => {
  const served = publicCatalogue();
  assert.equal(served.layers.length, 63);
  assert.equal(served.feeds.length, 1005);
  for (const entry of served.layers) {
    assert.equal(entry.kind, 'layer');
    assert.equal(Object.hasOwn(entry, 'reader'), false);
    assert.equal(Object.hasOwn(entry, 'key'), false);
    // The panel may show what was measured, never the body that was measured.
    if (entry.probe) assert.deepEqual(Object.keys(entry.probe).sort(), ['bytes', 'http']);
  }
  for (const entry of served.feeds) assert.equal(entry.kind, 'feed');
});

test('lookup is exact: an unknown id is null', () => {
  assert.equal(worldEntry('natural').id, 'natural');
  assert.equal(worldEntry('natural ')?.id, undefined);
  assert.equal(worldEntry(''), null);
  assert.equal(worldEntry(null), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WORLD_FEEDS,
  WORLD_LAYERS,
  catalogueSummary,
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

test('every entry names its source, provider, attribution and licence', () => {
  for (const entry of [...WORLD_LAYERS, ...WORLD_FEEDS]) {
    assert.ok(entry.id, `${entry.id}: id`);
    assert.ok(entry.label || entry.name, `${entry.id}: label`);
    assert.ok(entry.category, `${entry.id}: category`);
    assert.ok(entry.provider, `${entry.id}: provider`);
    assert.ok(entry.attribution, `${entry.id}: attribution`);
    assert.ok(entry.license, `${entry.id}: licence`);
    assert.ok(['live', 'key', 'static'].includes(entry.access), `${entry.id}: access`);
  }
});

test('a keyed or bundled entry says why it cannot be read here', () => {
  for (const entry of WORLD_LAYERS.filter((row) => row.access !== 'live')) {
    assert.equal(typeof entry.reason, 'string', `${entry.id}: reason`);
    assert.ok(entry.reason.length > 10, `${entry.id}: reason is explicit`);
  }
});

test('a readable layer declares a public address and a reader', () => {
  for (const entry of WORLD_LAYERS.filter((row) => row.access === 'live')) {
    assert.match(entry.sourceUrl, /^https:\/\//, `${entry.id}: url`);
    assert.ok(entry.reader, `${entry.id}: reader`);
  }
});

test('summary counts derive from the rows', () => {
  const summary = catalogueSummary();
  assert.equal(summary.layers, 63);
  assert.equal(summary.feeds, 1005);
  assert.equal(summary.liveLayers + summary.keyLayers + summary.staticLayers, 63);
  assert.equal(summary.liveLayers, 6);
  assert.equal(summary.keyLayers, 4);
});

test('the served catalogue carries no reader internals', () => {
  const served = publicCatalogue();
  assert.equal(served.layers.length, 63);
  assert.equal(served.feeds.length, 1005);
  for (const entry of served.layers) {
    assert.equal(entry.kind, 'layer');
    assert.equal(Object.hasOwn(entry, 'reader'), false);
    assert.equal(Object.hasOwn(entry, 'key'), false);
  }
  for (const entry of served.feeds) assert.equal(entry.kind, 'feed');
});

test('lookup is exact: an unknown id is null', () => {
  assert.equal(worldEntry('natural').id, 'natural');
  assert.equal(worldEntry('natural ')?.id, undefined);
  assert.equal(worldEntry(''), null);
  assert.equal(worldEntry(null), null);
});

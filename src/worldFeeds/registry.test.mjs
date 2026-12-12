import { test } from 'node:test';
import assert from 'node:assert/strict';

import measurements from './measurements.json' with { type: 'json' };
import {
  MEASURED_AT,
  WORLD_FEEDS,
  WORLD_LAYERS,
  catalogueSummary,
  duplicateOf,
  isReadable,
  isRefused,
  publicCatalogue,
  worldEntry,
} from './registry.mjs';

test('the catalogue keeps every layer and feed of the source, once', () => {
  assert.equal(WORLD_LAYERS.length, 63);
  assert.equal(WORLD_FEEDS.length, 1305);
  assert.equal(new Set(WORLD_LAYERS.map((entry) => entry.id)).size, 63);
  assert.equal(new Set(WORLD_FEEDS.map((entry) => entry.id)).size, 1305);
  assert.equal(new Set(WORLD_FEEDS.map((entry) => entry.url)).size, 1305);
});

test('the five other editions add their feeds, each once, and keep the first 1 005', () => {
  const extra = WORLD_FEEDS.filter((entry) => entry.edition !== 'full');
  assert.equal(extra.length, 300);
  assert.equal(WORLD_FEEDS.filter((entry) => entry.edition === 'full').length, 1005);
  // A feed already listed by the full edition is not listed twice.
  assert.deepEqual(
    [...new Set(extra.map((entry) => entry.edition))].sort(),
    ['commodity', 'energy', 'finance', 'happy', 'tech'],
  );
  for (const entry of extra) assert.match(entry.category, /^[a-z]+-[a-z0-9-]+$/);
});

test('a feed the measurement saw refuse says its code; a readable one says nothing', () => {
  const refused = WORLD_FEEDS.filter((entry) => entry.probe);
  assert.equal(refused.length, 61);
  for (const entry of refused) {
    assert.equal(isRefused(entry), true, entry.id);
    assert.notEqual(entry.probe.http, 200, entry.id);
  }
  assert.equal(WORLD_FEEDS.filter((entry) => !entry.probe).length, 1244);
  assert.equal(catalogueSummary().refusedFeeds, 61);
});

test('no feed is given a stored 200: a count is read live or it is not stated', () => {
  for (const entry of WORLD_FEEDS) if (entry.probe) assert.notEqual(entry.probe.http, 200, entry.id);
});

test('a feed measured not readable is not in the catalogue at all', () => {
  for (const url of [
    'https://venturebeat.com/feed/',
    'https://www.eu-startups.com/feed/',
    'https://finance.yahoo.com/rss/topstories',
    'https://www.coindesk.com/arc/outboundfeeds/rss/',
    'https://www.arabianbusiness.com/news-sitemap.xml',
    'https://www.positive.news/feed/',
    'https://www.eia.gov/rss/press_room.xml',
  ])
    assert.equal(WORLD_FEEDS.some((entry) => entry.url === url), false, url);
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
  assert.equal(summary.layers, 57);
  assert.equal(summary.feeds, 1305);
  assert.equal(
    summary.liveLayers + summary.keyLayers + summary.unavailableLayers,
    57,
  );
  assert.equal(summary.liveLayers, 9);
  assert.equal(summary.keyLayers, 9);
  assert.equal(summary.measuredAt, MEASURED_AT);
});

test('the four layers the brief names as key-gated stay key-gated', () => {
  for (const id of ['ais', 'live-tankers', 'ucdp-events']) {
    const entry = worldEntry(id);
    assert.equal(entry.access, 'key', id);
    assert.equal(isReadable(entry), false, id);
  }
});

test('the served catalogue carries no reader internals', () => {
  const served = publicCatalogue();
  assert.equal(served.layers.length, 57);
  assert.equal(served.feeds.length, 1305);
  for (const entry of served.layers) {
    assert.equal(entry.kind, 'layer');
    assert.equal(Object.hasOwn(entry, 'reader'), false);
    assert.equal(Object.hasOwn(entry, 'key'), false);
    // The panel may show what was measured, never the body that was measured.
    if (entry.probe) assert.deepEqual(Object.keys(entry.probe).sort(), ['bytes', 'http']);
  }
  for (const entry of served.feeds) {
    assert.equal(entry.kind, 'feed');
    // A refused feed publishes the code it answered, never a count.
    if (entry.probe) {
      assert.deepEqual(Object.keys(entry.probe).sort(), ['bytes', 'http']);
      assert.notEqual(entry.probe.http, 200, entry.id);
    }
    assert.equal(Object.hasOwn(entry, 'count'), false, entry.id);
  }
});

test('la couche ATLAS des sièges sert les points publiés par Wikidata', () => {
  for (const id of ['tech-h-qs']) {
    const entry = worldEntry(id);
    assert.equal(entry.access, 'live', `${id}: live`);
    assert.equal(entry.reader, 'wikidata', `${id}: lecteur`);
    assert.equal(entry.license, 'CC0 1.0 (Wikidata)', `${id}: licence`);
    assert.match(entry.sourceUrl, /^https:\/\/query\.wikidata\.org\//, id);
    assert.ok(entry.unit, `${id}: unite`);
    assert.ok(isReadable(entry), `${id}: lisible`);
    // Le verdict du catalogue amont n'est pas réécrit : il reste mesuré.
    const upstream = WORLD_LAYERS.find((row) => row.id === id);
    assert.equal(upstream.access, 'unavailable', `${id}: verdict amont`);
    assert.notEqual(upstream.reason, undefined, `${id}: raison amont`);
  }
});

test('lookup is exact: an unknown id is null', () => {
  assert.equal(worldEntry('natural').id, 'natural');
  assert.equal(worldEntry('natural ')?.id, undefined);
  assert.equal(worldEntry(''), null);
  assert.equal(worldEntry(null), null);
});

test('une famille servie par une couche branchée ne se compte qu’une fois', () => {
  const duplicates = {
    flights: 'flights',
    military: 'military',
    satellites: 'satellites',
    fires: 'local-firms',
    cables: 'telegeography-submarine-cables',
    datacenters: 'local-datacenters',
  };
  const served = publicCatalogue();
  for (const [id, survivor] of Object.entries(duplicates)) {
    assert.equal(duplicateOf(id), survivor, `${id}: la couche qui le sert`);
    // Elle quitte le catalogue servi, qui ne nomme qu’une entrée par famille.
    assert.equal(
      served.layers.some((row) => row.id === id),
      false,
      `${id}: doublon retiré du catalogue servi`,
    );
  }
  // Les lignes amont restent lisibles : des couches ATLAS lisent leurs points.
  for (const id of Object.keys(duplicates))
    assert.ok(worldEntry(id), `${id}: entrée toujours lisible`);
  // Aucun flux ne part avec la ligne retirée : les flux ne nomment pas de couche.
  assert.equal(served.feeds.length, 1305);
  assert.equal(duplicateOf('natural'), null);
});

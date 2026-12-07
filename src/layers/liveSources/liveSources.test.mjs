import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_LAYER_ENTRIES,
  LIVE_LAYER_IDS,
  createLiveSourceLayer,
  createLiveSourceLayers,
} from './index.js';
import {
  LAYER_STATE_REGISTRY,
  LAYER_STATE_TOKEN_RESERVATIONS,
} from '../../data/layerState.js';
import {
  confirmedLiveSources,
  liveLayerEntries,
} from '../../live/registry.mjs';

const tokens = new Map(
  LAYER_STATE_REGISTRY.map((entry) => [entry.id, entry.token]),
);

test('every confirmed live source is a catalog layer with an allocated token', () => {
  assert.equal(LIVE_LAYER_IDS.length, liveLayerEntries().length);
  assert.ok(LIVE_LAYER_IDS.length >= 40);
  // 39 stand-alone feeds plus the four grouped world layers, whose members are
  // the 1 096 per-operator rows kept in sources.json.
  assert.equal(
    liveLayerEntries().reduce(
      (total, entry) => total + (entry.urls?.length || 1),
      0,
    ),
    confirmedLiveSources().length,
  );
  for (const id of LIVE_LAYER_IDS) {
    assert.ok(tokens.has(id), `${id} has no layer-state entry`);
    assert.equal(LAYER_STATE_TOKEN_RESERVATIONS[id], tokens.get(id), id);
  }
});

test('each live source belongs to exactly one layer', () => {
  const layerIds = new Set(LIVE_LAYER_IDS);
  const groupIds = new Set(
    LIVE_LAYER_ENTRIES.filter((entry) => entry.urls?.length).map((e) => e.id),
  );
  const urls = [];
  for (const entry of LIVE_LAYER_ENTRIES) {
    urls.push(...(entry.urls?.length ? entry.urls : [entry.url]));
  }
  assert.equal(new Set(urls).size, urls.length, 'a feed is collected twice');
  for (const source of confirmedLiveSources()) {
    const standalone = layerIds.has(source.id);
    const grouped = Boolean(source.group) && groupIds.has(source.group);
    assert.notEqual(
      standalone,
      grouped,
      `${source.id} is ${standalone ? 'both a layer and' : 'neither a layer nor'} a group member`,
    );
  }
  assert.equal(
    LIVE_LAYER_ENTRIES.reduce(
      (total, entry) => total + (entry.urls?.length || 1),
      0,
    ),
    confirmedLiveSources().length,
  );
});

test('world layers poll on a cadence their member count can honour', () => {
  const groups = LIVE_LAYER_ENTRIES.filter((entry) => entry.urls?.length);
  assert.equal(groups.length, 7);
  for (const entry of groups) {
    assert.ok(entry.members > 1, entry.id);
    // One snapshot walks every member with a small pool, so a minute is the
    // floor and five minutes the ceiling for the largest layer.
    assert.ok(
      entry.updateIntervalMs >= 60_000,
      `${entry.id} polls every ${entry.updateIntervalMs} ms`,
    );
    assert.ok(entry.updateIntervalMs <= 300_000, entry.id);
  }
});

test('the citizen-sensor world layer samples a bounded window of its members', () => {
  const air = LIVE_LAYER_ENTRIES.find(
    (entry) => entry.id === 'live-air-sensors',
  );
  assert.ok(air, 'live-air-sensors is missing from the catalogue');
  assert.ok(air.members >= 10_000, `only ${air.members} sensors`);
  assert.equal(air.urls.length, air.members);
  assert.equal(new Set(air.urls).size, air.urls.length);
  assert.ok(air.sample > 0 && air.sample < air.members, `${air.sample}`);
  assert.ok(
    air.updateIntervalMs >= 60_000 && air.updateIntervalMs <= 300_000,
    `${air.updateIntervalMs} ms`,
  );
});

test('every layer exposes the manager contract', async () => {
  for (const layer of createLiveSourceLayers()) {
    assert.equal(typeof layer.id, 'string');
    assert.equal(typeof layer.name, 'string');
    assert.ok(layer.icon.length > 0, layer.id);
    assert.equal(typeof layer.source, 'string');
    assert.ok(Number.isFinite(layer.updateInterval), layer.id);
    for (const method of [
      'init',
      'enable',
      'disable',
      'update',
      'getStats',
      'destroy',
    ])
      assert.equal(typeof layer[method], 'function', `${layer.id}.${method}`);
    const stats = layer.getStats();
    assert.equal(stats.count, 0);
    assert.equal(stats.source, layer.id);
  }
});

test('a disabled layer performs no request and stays enable-able', async () => {
  const layer = createLiveSourceLayer('pegelonline', {
    fetchImpl: async () => {
      throw new Error('network must not be reached while disabled');
    },
  });
  await layer.update(null, {});
  assert.equal(layer.getStats().count, 0);
  layer.init({});
  assert.equal(layer.enable(), true);
  assert.equal(layer.enabled, true);
  assert.equal(layer.disable(), true);
  assert.equal(await layer.destroy(), true);
});

test('an enabled live layer draws its points and clears them when disabled', async () => {
  const added = [];
  const viewer = {
    dataSources: {
      add(dataSource) {
        added.push(dataSource);
        return Promise.resolve(dataSource);
      },
      remove() {
        return true;
      },
    },
  };
  const layer = createLiveSourceLayer('pegelonline', {
    fetchImpl: async () => ({
      ok: true,
      json: async () => [
        {
          uuid: 'b475386c',
          longname: 'CELLE',
          latitude: 52.6,
          longitude: 10.06,
        },
      ],
    }),
  });
  layer.init(viewer);
  assert.equal(added.length, 1);
  assert.equal(layer.getStats().rendered, 0);

  layer.enable();
  await layer.update(viewer, {});
  assert.equal(layer.getStats().count, 1);
  assert.equal(layer.getStats().rendered, 1);
  assert.equal(layer.dataSource.show, true);
  const [entity] = layer.dataSource.entities.values;
  assert.match(entity.id, /^pegelonline:/);
  assert.equal(entity.gevLabelModel.title, 'CELLE');
  assert.ok(entity.gevLabelModel.details.length > 0);
  assert.ok(!entity.gevLabelModel.details.join(' ').includes('latitude'));

  layer.disable();
  assert.equal(layer.dataSource.show, false);
  assert.equal(layer.dataSource.entities.values.length, 0);
  assert.equal(layer.getStats().rendered, 0);

  await layer.destroy();
  assert.equal(layer.dataSource, null);
});

test('an unconfirmed id is refused instead of producing an empty layer', () => {
  assert.throws(() => createLiveSourceLayer('openaq'), /not confirmed/);
  assert.throws(() => createLiveSourceLayer('aisstream'), /not confirmed/);
});

test('every live layer reaches the panel under its family heading', () => {
  const layers = createLiveSourceLayers();
  const groups = new Map();
  for (const layer of layers) {
    // The panel skips a row only when a module opts out explicitly.
    assert.notEqual(layer.showInTogglePanel, false, layer.id);
    // Heading and order come from the catalog family, so 1 135 rows group into
    // the families the catalogue publishes instead of one anonymous heap.
    assert.equal(layer.panelGroup, layer.family, layer.id);
    assert.ok(Number.isFinite(layer.panelGroupOrder), layer.id);
    groups.set(layer.panelGroup, (groups.get(layer.panelGroup) ?? 0) + 1);
  }
  assert.ok(groups.size >= 5, `families on screen: ${groups.size}`);
  assert.equal(
    [...groups.values()].reduce((sum, count) => sum + count, 0),
    layers.length,
  );
  // Every family heading is a real catalog family, never a placeholder.
  for (const group of groups.keys())
    assert.ok(
      layers.some((layer) => layer.family === group),
      group,
    );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_SCENARIOS,
  MAP_SCENARIO_REPRESENTATIONS,
  createMapScenarioCatalog,
} from './mapScenarios.js';

const LAYER_IDS = [
  'business-intel',
  'market-cells',
  'market-reference',
  'market-routes',
  'register-coverage',
  'macro',
  'gdp',
];

function managerFixture(ids = LAYER_IDS) {
  const calls = [];
  const studies = {};
  const layers = new Map(
    ids.map((id) => {
      const module = {
        setStudy(next) {
          studies[id] = next;
        },
      };
      return [id, { enabled: false, module }];
    }),
  );
  return {
    layers,
    calls,
    studies,
    async setEnabled(id, enabled, options) {
      calls.push({ id, enabled, options });
      const entry = layers.get(id);
      if (!entry) return undefined;
      entry.enabled = enabled;
      return true;
    },
  };
}

test('built-in scenarios cover every declared representation with real layers', () => {
  const scenarios = MAP_SCENARIOS.list();
  assert.equal(scenarios.length, 7);
  assert.deepEqual(
    new Set(scenarios.map((scenario) => scenario.representation)),
    new Set(MAP_SCENARIO_REPRESENTATIONS),
  );
  for (const scenario of scenarios) {
    assert.ok(scenario.layers.length > 0, scenario.id);
    for (const layer of scenario.layers)
      assert.ok(LAYER_IDS.includes(layer.id), `${scenario.id}: ${layer.id}`);
    for (const layerId of scenario.release)
      assert.equal(
        scenario.layers.some((layer) => layer.id === layerId),
        false,
      );
  }
});

test('applying a scenario releases the other readings before enabling its own', async () => {
  const manager = managerFixture();
  const report = await MAP_SCENARIOS.apply('density', manager, {
    cellKm: 5,
    sector: 'food',
  });

  assert.equal(report.ok, true);
  assert.deepEqual(report.applied, ['market-cells']);
  assert.equal(report.released.includes('business-intel'), true);
  assert.equal(manager.calls[0].id, 'business-intel');
  assert.equal(manager.calls[0].enabled, false);
  assert.equal(manager.calls[0].options.origin, 'scenario');
  const enabled = manager.calls.find((call) => call.id === 'market-cells');
  assert.equal(enabled.enabled, true);
  assert.deepEqual(manager.studies['market-cells'], {
    cellKm: 5,
    sector: 'food',
  });
});

test('routes and comparison pass the study values their layers read', async () => {
  const manager = managerFixture();
  await MAP_SCENARIOS.apply('routes', manager, {
    city: 'Lyon',
    sector: 'food',
    speedKmH: 55,
  });
  await MAP_SCENARIOS.apply('reference', manager, {
    sector: 'food',
    weight: 'gdp',
  });

  assert.deepEqual(manager.studies['market-routes'], {
    city: 'Lyon',
    sector: 'food',
    speedKmH: 55,
  });
  assert.deepEqual(manager.studies['market-reference'], {
    weight: 'gdp',
    sector: 'food',
  });
});

test('a missing layer is reported and does not hide the failure', async () => {
  const manager = managerFixture(['business-intel']);
  const report = await MAP_SCENARIOS.apply('gdp-points', manager);

  assert.equal(report.ok, false);
  assert.deepEqual(report.missing, ['gdp']);
  assert.deepEqual(report.applied, []);
});

test('a refused enable is reported as failed, not applied', async () => {
  const manager = managerFixture();
  manager.setEnabled = async (id, enabled) => {
    if (id === 'macro' && enabled) return false;
    manager.layers.get(id).enabled = enabled;
    return true;
  };

  const report = await MAP_SCENARIOS.apply('macro-points', manager);
  assert.equal(report.ok, false);
  assert.deepEqual(report.failed, [{ id: 'macro', reason: 'unavailable' }]);
});

test('a conflict that cannot be released keeps the scenario incomplete', async () => {
  const manager = managerFixture();
  manager.setEnabled = async (id, enabled) => {
    if (id === 'business-intel' && !enabled) throw new Error('release refused');
    manager.layers.get(id).enabled = enabled;
    return true;
  };

  const report = await MAP_SCENARIOS.apply('density', manager, { cellKm: 3 });
  assert.equal(report.ok, false);
  assert.deepEqual(report.releaseFailed, [
    { id: 'business-intel', reason: 'release refused' },
  ]);
});

test('deactivating a scenario turns its own layers off only', async () => {
  const manager = managerFixture();
  await manager.setEnabled('market-cells', true);

  const report = await MAP_SCENARIOS.deactivate('density', manager);
  assert.equal(report.ok, true);
  assert.deepEqual(report.disabled, ['market-cells']);
  assert.equal(manager.layers.get('market-cells').enabled, false);
  assert.equal(manager.layers.get('gdp').enabled, false);
});

test('an extension can register a validated reading and cannot duplicate it', () => {
  const catalog = createMapScenarioCatalog({ scenarios: [] });
  const extension = {
    id: 'custom-points',
    label: 'Custom points',
    representation: 'points',
    layers: [{ id: 'business-intel' }],
    release: [],
  };

  const registered = catalog.register(extension);
  assert.equal(registered.id, 'custom-points');
  assert.equal(catalog.get('custom-points').label, 'Custom points');
  assert.throws(() => catalog.register(extension), /already registered/);
  assert.throws(
    () => catalog.register({ ...extension, id: 'bad', representation: 'nope' }),
    /Unknown representation/,
  );
  assert.throws(
    () => catalog.register({ ...extension, id: 'bad', layers: [] }),
    /at least one layer/,
  );
  assert.throws(
    () =>
      catalog.register({
        ...extension,
        id: 'bad',
        layers: [{ id: 'business-intel' }, { id: 'business-intel' }],
      }),
    /Duplicate layer/,
  );
});

test('an unknown scenario name is rejected at the catalog boundary', () => {
  const catalog = createMapScenarioCatalog();
  assert.throws(
    () => catalog.apply('missing', managerFixture()),
    /Unknown map scenario/,
  );
  assert.throws(
    () => catalog.deactivate('missing', managerFixture()),
    /Unknown map scenario/,
  );
});

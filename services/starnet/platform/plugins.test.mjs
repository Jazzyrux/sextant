import test from 'node:test';
import assert from 'node:assert/strict';
import { createExtensionRegistry } from './registry.js';
import { loadPlugins } from './plugins.js';

const plugin = (id) => ({
  id,
  setup(registry) {
    registry.register({
      id: `skill.${id}`,
      kind: 'skill',
      label: id,
      run: async (input) => ({ echo: input?.value ?? null }),
    });
  },
});

test('a manifest plugin registers through the same registry as the built-ins', async () => {
  const registry = createExtensionRegistry({ env: {} });
  const logs = [];
  const result = await loadPlugins({
    registry,
    plugins: [plugin('demo')],
    logger: (level, message) => logs.push([level, message]),
  });
  assert.deepEqual(
    result.loaded.map((entry) => entry.id),
    ['demo'],
  );
  assert.equal(registry.get('skill.demo').kind, 'skill');
  assert.equal(logs[0][0], 'info');
});

test('a broken plugin is reported and skipped without taking the others down', async () => {
  const registry = createExtensionRegistry({ env: {} });
  const result = await loadPlugins({
    registry,
    plugins: [
      { id: 'no-setup' },
      {
        id: 'crasher',
        setup() {
          throw new Error('boom');
        },
      },
      plugin('good'),
    ],
  });
  assert.deepEqual(
    result.loaded.map((entry) => entry.id),
    ['good'],
  );
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0].error, /setup/);
  assert.match(result.errors[1].error, /boom/);
  assert.equal(registry.has('skill.crasher'), false);
});

test('a plugin cannot register over an id already taken', async () => {
  const registry = createExtensionRegistry({ env: {} });
  registry.register({
    id: 'skill.squatter',
    kind: 'skill',
    label: 'x',
    run: () => ({}),
  });
  const result = await loadPlugins({
    registry,
    plugins: [
      {
        id: 'squat',
        setup() {
          registry.register({
            id: 'skill.squatter',
            kind: 'skill',
            label: 'y',
            run: () => ({}),
          });
        },
      },
    ],
  });
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /déjà/);
});

test('an empty manifest is no plugins, not a failure', async () => {
  const registry = createExtensionRegistry({ env: {} });
  const result = await loadPlugins({ registry, plugins: [] });
  assert.deepEqual(result.loaded, []);
  assert.deepEqual(result.errors, []);
});

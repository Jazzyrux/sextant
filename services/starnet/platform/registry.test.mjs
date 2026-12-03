import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExtensionRegistry,
  EXTENSION_KINDS,
  kindLabel,
} from './registry.js';

function registry(env = {}) {
  return createExtensionRegistry({ env });
}

test('a declaration is described with its readiness and no network call', () => {
  const extensions = registry({ SOME_KEY: 'yes' });
  extensions.register({
    id: 'connector.example',
    kind: 'connector',
    label: 'Example',
    description: 'A source',
    requires: ['SOME_KEY'],
  });
  extensions.register({
    id: 'connector.keyed',
    kind: 'connector',
    label: 'Keyed',
    requires: ['OTHER_KEY'],
  });
  const described = extensions.describeAll();
  assert.equal(described.length, 2);
  assert.equal(described[0].status, 'available');
  assert.equal(described[1].status, 'needs-config');
  assert.deepEqual(described[1].missing, ['OTHER_KEY']);
  assert.equal(described[0].executable, false);
});

test('a readiness function is read again, so a vault save applies without a restart', () => {
  const extensions = registry();
  let connected = false;
  extensions.register({
    id: 'connector.vaulted',
    kind: 'connector',
    label: 'Vaulted',
    requires: ['SERVICE_TOKEN'],
    readinessEnv: () => ({ SERVICE_TOKEN: connected ? 'saved' : '' }),
  });
  assert.equal(extensions.describe('connector.vaulted').status, 'needs-config');
  connected = true;
  assert.equal(extensions.describe('connector.vaulted').status, 'available');
});

test('duplicate ids, unknown kinds and malformed ids are refused', () => {
  const extensions = registry();
  const base = { kind: 'skill', label: 'X', run: () => ({}) };
  extensions.register({ ...base, id: 'skill.one' });
  assert.throws(
    () => extensions.register({ ...base, id: 'skill.one' }),
    /déjà enregistrée/,
  );
  assert.throws(
    () => extensions.register({ ...base, id: 'skill.two', kind: 'nope' }),
    /inconnu/,
  );
  assert.throws(
    () => extensions.register({ ...base, id: 'Bad ID' }),
    /invalide/,
  );
  assert.throws(
    () =>
      extensions.register({
        ...base,
        id: 'skill.three',
        kind: 'skill',
        run: null,
      }),
    /run/,
  );
  assert.throws(
    () => extensions.register({ kind: 'layer', id: 'layer.x' }),
    /label/,
  );
});

test('the catalog counts each kind and labels it in French', () => {
  const extensions = registry();
  extensions.register({ id: 'layer.a', kind: 'layer', label: 'A' });
  extensions.register({ id: 'layer.b', kind: 'layer', label: 'B' });
  const counts = extensions.counts();
  assert.equal(counts.layer, 2);
  for (const kind of EXTENSION_KINDS)
    assert.equal(typeof counts[kind], 'number');
  assert.equal(kindLabel('use-case'), 'Cas d’usage');
});

test('an agent declaration reports the runtime state the caller supplies', () => {
  const extensions = registry();
  extensions.register({
    id: 'agent.x',
    kind: 'agent',
    label: 'Agent X',
    intervalMs: 1000,
  });
  const described = extensions.describe('agent.x', {
    agents: new Map([['agent.x', { running: true, busy: false }]]),
  });
  assert.equal(described.status, 'running');
  assert.equal(described.intervalMs, 1000);
  assert.equal(extensions.describe('missing'), null);
});

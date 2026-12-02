import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAMILIES,
  loadRegistry,
  newSources,
  realtimeOnly,
  readyToWire,
  summarize,
  validateRegistry,
} from '../src/registry.mjs';

test('le registre fusionne le catalogue et les nouvelles sources sans doublon', () => {
  const entries = loadRegistry();
  assert.ok(entries.length >= 150, `registre trop court: ${entries.length}`);
  assert.deepEqual(validateRegistry(entries), []);
  const ids = new Set(entries.map((entry) => entry.id));
  assert.equal(ids.size, entries.length);
});

test('chaque entrée porte les champs nécessaires à une couche', () => {
  for (const entry of loadRegistry()) {
    assert.ok(FAMILIES.includes(entry.family), entry.id);
    assert.match(entry.url, /^(https|wss):\/\//, entry.id);
    assert.ok(entry.logic.length > 10, entry.id);
    assert.ok(entry.geom.length > 0, entry.id);
    assert.ok(entry.updateIntervalMs >= 5_000, entry.id);
  }
});

test('les nouvelles sources sont majoritairement temps réel et identifiables', () => {
  const entries = loadRegistry();
  const fresh = newSources(entries);
  assert.ok(fresh.length >= 40, `nouvelles sources: ${fresh.length}`);
  assert.ok(realtimeOnly(fresh).length >= 25);
  assert.ok(readyToWire(fresh).length >= 15);
  for (const entry of fresh) assert.equal(entry.origin, 'new');
});

test('une clé exigée sans variable d’environnement est refusée', () => {
  const broken = [
    ...loadRegistry(),
    {
      id: 'cassee',
      family: 'Mobilité terrestre',
      name: 'Source cassée',
      url: 'https://example.org/x',
      protocol: 'http-json',
      auth: 'Clé payante',
      auth_env: null,
      cadence: '1 min',
      geom: 'points',
      tracks: 'rien',
      logic: 'une règle suffisamment longue',
      license: 'n/c',
      realtime: true,
      needsKey: true,
      origin: 'new',
    },
  ];
  assert.ok(validateRegistry(broken).some((error) => error.includes('cassee')));
});

test('le résumé compte les familles, protocoles et origines', () => {
  const summary = summarize(loadRegistry());
  assert.equal(summary.total, summary.byOrigin.catalogue + summary.byOrigin.new);
  assert.equal(Object.keys(summary.byFamily).length, 16);
  assert.equal(
    Object.values(summary.byFamily).reduce((sum, count) => sum + count, 0),
    summary.total,
  );
});

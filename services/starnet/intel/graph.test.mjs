import test from 'node:test';
import assert from 'node:assert/strict';
import { openBusinessStore } from '../agents/store.js';
import { openIntelStore } from './store.js';
import {
  buildEntityGraph,
  featuresOf,
  similarEntities,
  similarity,
} from './graph.js';

function book() {
  const store = openBusinessStore({ file: ':memory:' });
  store.upsert({
    source: 'test',
    id: 'a',
    name: 'Boulangerie Martin',
    sector: 'food',
    city: 'Lyon',
    country: 'FR',
    lat: 45.764,
    lon: 4.8357,
    employees: 8,
    revenue: 400_000,
    revenueBasis: 'reported',
    completeness: 70,
    phone: '0400000000',
    website: 'https://martin.test',
    products: 'pain, viennoiserie',
    director: 'Jeanne Martin',
  });
  store.upsert({
    source: 'test',
    id: 'b',
    name: 'Pâtisserie Durand',
    sector: 'food',
    city: 'Lyon',
    country: 'FR',
    lat: 45.77,
    lon: 4.84,
    employees: 9,
    revenue: 380_000,
    completeness: 65,
    phone: '0400000001',
  });
  store.upsert({
    source: 'test',
    id: 'c',
    name: 'Chocolaterie Voiron',
    sector: 'food',
    city: 'Grenoble',
    country: 'FR',
    lat: 45.19,
    lon: 5.72,
    employees: 40,
    revenue: 2_000_000,
    completeness: 80,
    website: 'https://voiron.test',
  });
  return store;
}

test('a company graph carries nodes, edges and the basis of each', () => {
  const store = book();
  const intelStore = openIntelStore({ file: ':memory:' });
  const { subjectKey, graph } = buildEntityGraph({
    store,
    intelStore,
    subject: { type: 'company', id: 'a' },
  });
  assert.equal(subjectKey, 'company:a');
  assert.ok(
    graph.nodes.some(
      (node) => node.type === 'sector' && node.label.includes('Alimentation'),
    ),
  );
  assert.ok(
    graph.nodes.some(
      (node) => node.type === 'person' && node.label === 'Jeanne Martin',
    ),
  );
  assert.ok(
    graph.nodes.some(
      (node) => node.type === 'product' && node.label === 'pain',
    ),
  );
  assert.ok(
    graph.edges.some(
      (edge) => edge.relation === 'nearest_peer' && edge.basis === 'derived',
    ),
  );
  assert.equal(graph.metrics.revenueBasis, 'reported');
  assert.equal(graph.missing.length, 7);
  assert.equal(graph.ml.features.vector.length, 9);
  assert.ok(graph.neighbours.length >= 1);
  assert.equal(graph.neighbours[0].name, 'Pâtisserie Durand');
  store.close();
  intelStore.close();
});

test('attached facts fill a dimension and remove it from the missing list', () => {
  const store = book();
  const intelStore = openIntelStore({ file: ':memory:' });
  intelStore.declareSource({
    id: 'hr.paie',
    kind: 'sqlite',
    label: 'Paie',
    dimension: 'hr',
    config: { path: '/tmp/x', query: 'SELECT 1' },
    mapping: { name: 'company', metrics: { headcount: 'h' } },
  });
  intelStore.writeFacts('hr.paie', [
    {
      entityKey: 'boulangerie martin',
      entityName: 'Boulangerie Martin',
      metric: 'headcount',
      value: 8,
    },
  ]);
  const { graph } = buildEntityGraph({
    store,
    intelStore,
    subject: { type: 'company', id: 'a' },
  });
  assert.ok(!graph.missing.includes('hr'));
  assert.equal(graph.facts[0].metric, 'headcount');
  assert.ok(
    graph.nodes.some(
      (node) => node.id === 'dimension:hr' && node.status === 'attached',
    ),
  );
  store.close();
  intelStore.close();
});

test('sector and city subjects aggregate the book and compare to the reference', () => {
  const store = book();
  const intelStore = openIntelStore({ file: ':memory:' });
  const sector = buildEntityGraph({
    store,
    intelStore,
    subject: { type: 'sector', sector: 'food' },
  });
  assert.equal(sector.graph.metrics.companies, 3);
  assert.equal(sector.graph.comparison.rows[0].name, 'Lyon');
  const city = buildEntityGraph({
    store,
    intelStore,
    subject: { type: 'city', city: 'Lyon' },
  });
  assert.equal(city.graph.metrics.companies, 2);
  assert.equal(city.graph.sectors[0].label.includes('Alimentation'), true);
  store.close();
  intelStore.close();
});

test('a submitted entity outside the book still gets its own context', () => {
  const store = book();
  const intelStore = openIntelStore({ file: ':memory:' });
  const { subjectKey, graph } = buildEntityGraph({
    store,
    intelStore,
    subject: {
      type: 'custom',
      name: 'Réseau Nord',
      sector: 'food',
      city: 'Lille',
      employees: 120,
    },
  });
  assert.equal(subjectKey, 'custom:reseau nord');
  assert.equal(graph.subject.linked, false);
  assert.equal(graph.metrics.employees, 120);
  assert.equal(graph.metrics.revenueBasis, null);
  const linked = buildEntityGraph({
    store,
    intelStore,
    subject: { type: 'custom', name: 'Boulangerie Martin' },
  });
  assert.equal(linked.graph.subject.linked, true);
  store.close();
  intelStore.close();
});

test('similarity prefers the closer record and explains itself', () => {
  const store = book();
  const near = store.get('b');
  const far = store.get('c');
  const anchor = { features: featuresOf(store.get('a')) };
  const left = similarity(
    anchor,
    { features: featuresOf(near) },
    { distanceKm: 0.7 },
  );
  const right = similarity(
    anchor,
    { features: featuresOf(far) },
    { distanceKm: 70 },
  );
  assert.ok(left.score > right.score);
  assert.ok(left.shared.includes('secteur'));
  assert.ok(left.distanceKm < 1);
  const ranked = similarEntities({ store, subject: { id: 'a' }, limit: 3 });
  assert.equal(ranked[0].name, 'Pâtisserie Durand');
  store.close();
});

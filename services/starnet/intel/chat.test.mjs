import test from 'node:test';
import assert from 'node:assert/strict';
import { openBusinessStore } from '../agents/store.js';
import {
  answerBusinessQuestion,
  parseBusinessQuestion,
} from '../agents/chat.js';
import { createIntel } from './index.js';

function book() {
  const store = openBusinessStore({ file: ':memory:' });
  const rows = [
    ['a', 'Boulangerie Martin', 'food', 'Lyon', 45.764, 4.8357, 8, 400_000],
    ['b', 'Pâtisserie Durand', 'food', 'Lyon', 45.77, 4.84, 9, 380_000],
    [
      'c',
      'Chocolaterie Voiron',
      'food',
      'Grenoble',
      45.19,
      5.72,
      40,
      2_000_000,
    ],
    ['d', 'Boulangerie Nord', 'food', 'Paris', 48.85, 2.35, 6, 300_000],
  ];
  for (const [id, name, sector, city, lat, lon, employees, revenue] of rows)
    store.upsert({
      source: 'test',
      id,
      name,
      sector,
      city,
      country: 'FR',
      lat,
      lon,
      employees,
      revenue,
    });
  return store;
}

test('the intents are recognised before the generic ones', () => {
  assert.equal(
    parseBusinessQuestion('graphify Boulangerie Martin').intent,
    'graph',
  );
  assert.equal(
    parseBusinessQuestion('qui me ressemble le plus ?').intent,
    'similar',
  );
  assert.equal(
    parseBusinessQuestion('planifie une tournée à Lyon').intent,
    'tour',
  );
  assert.equal(
    parseBusinessQuestion('sectorise ce marché').intent,
    'territory',
  );
  assert.equal(
    parseBusinessQuestion('part de marché vs population à Lyon').intent,
    'reference',
  );
  assert.equal(
    parseBusinessQuestion('combien d’entreprises à Lyon ?').intent,
    'metrics',
  );
});

test('without the intelligence layer the answer says so instead of inventing one', async () => {
  const store = book();
  const answer = await answerBusinessQuestion({
    message: 'graphify Boulangerie Martin',
    store,
  });
  assert.equal(answer.intent, 'graph');
  assert.match(answer.answer, /n’est pas branchée/);
  store.close();
});

test('graphify answers with a revision, the missing dimensions and the neighbours', async () => {
  const store = book();
  const intel = createIntel({
    env: { GEV_INTEL_DB: ':memory:' },
    getBook: () => store,
  });
  const answer = await answerBusinessQuestion({
    message: 'graphify Boulangerie Martin',
    store,
    intel,
  });
  assert.equal(answer.intent, 'graph');
  assert.match(answer.answer, /révision 1/);
  assert.match(answer.answer, /Dimensions absentes/);
  assert.equal(answer.stats.revision, 1);
  assert.ok(answer.graph.metrics.sectorPeers >= 4);
  // A second run keeps the first revision addressable.
  const again = await answerBusinessQuestion({
    message: 'graphify Boulangerie Martin',
    store,
    intel,
  });
  assert.equal(again.stats.revision, 2);
  intel.close();
  store.close();
});

test('a tour is ordered, measured and labelled as an estimate', async () => {
  const store = book();
  const intel = createIntel({
    env: { GEV_INTEL_DB: ':memory:' },
    getBook: () => store,
  });
  const answer = await answerBusinessQuestion({
    message: 'planifie une tournée à Lyon',
    store,
    intel,
  });
  assert.equal(answer.intent, 'tour');
  assert.ok(answer.stats.stops >= 2);
  assert.equal(answer.tour.basis, 'estimated');
  assert.match(answer.answer, /km/);
  intel.close();
  store.close();
});

test('territory and reference answers carry their numbers and their caveats', async () => {
  const store = book();
  const intel = createIntel({
    env: { GEV_INTEL_DB: ':memory:' },
    getBook: () => store,
  });
  const territory = await answerBusinessQuestion({
    message: 'sectorise les chocolatiers',
    store,
    intel,
  });
  assert.equal(territory.intent, 'territory');
  assert.ok(territory.stats.cells >= 1);
  assert.equal(territory.territory.sector, 'food');
  assert.match(territory.answer, /concentration/);

  const reference = await answerBusinessQuestion({
    message: 'la part de marché vs la population',
    store,
    intel,
  });
  assert.equal(reference.intent, 'reference');
  assert.ok(reference.reference.rows.length > 0);
  assert.equal(reference.reference.sector, null);
  assert.match(reference.answer, /tous secteurs/);
  intel.close();
  store.close();
});

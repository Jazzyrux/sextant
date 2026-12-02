import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerBusinessQuestion,
  formatMoney,
  parseBusinessQuestion,
  resolvePlace,
  scoreTarget,
} from './chat.js';
import { openBusinessStore } from './store.js';
import { seedDemoCompanies } from './seed.js';

function storeWithDemo() {
  const store = openBusinessStore({ file: ':memory:' });
  store.upsertMany(seedDemoCompanies());
  return store;
}

const PARIS = { lat: 48.8566, lon: 2.3522 };

test('a sector and "ma ville" resolve to the nearest gazetteer city', () => {
  const parsed = parseBusinessQuestion(
    'je cherche les chocolatiers de ma ville',
    PARIS,
  );
  assert.equal(parsed.intent, 'find');
  assert.equal(parsed.sector, 'food');
  assert.equal(parsed.subsector, 'chocolate');
  assert.equal(parsed.place.city, 'Paris');
});

test('a named city in the text wins over the camera position', () => {
  const parsed = parseBusinessQuestion(
    'où sont les chocolatiers à Lyon ?',
    PARIS,
  );
  assert.equal(parsed.place.city, 'Lyon');
});

test('a target question carries both the intent and the company profile phrase', () => {
  const parsed = parseBusinessQuestion(
    'je suis une entreprise qui produit et vend du chocolat, qui sont mes cibles ?',
  );
  assert.equal(parsed.intent, 'targets');
  assert.equal(parsed.sector, 'food');
  assert.equal(parsed.subsector, 'chocolate');
  assert.match(parsed.profileText, /chocolat/);
});

test('a bare camera position outside the gazetteer is still a place', () => {
  const place = resolvePlace('autour de moi', { lat: -17.7, lon: -149.4 });
  assert.equal(place.city, null);
  assert.equal(place.label, '-17.70, -149.40');
});

test('money formatting stays readable at every magnitude', () => {
  assert.equal(formatMoney(950), '950 €');
  assert.equal(formatMoney(12_500), '13 k€');
  assert.equal(formatMoney(3_400_000), '3,4 M€');
  assert.equal(formatMoney(2_100_000_000), '2,1 Md€');
  assert.equal(formatMoney(null), null);
});

test('the find answer lists the demo chocolatiers around Paris and frames the camera', async () => {
  const store = storeWithDemo();
  const answer = await answerBusinessQuestion({
    message: 'je cherche les chocolatiers de ma ville',
    at: PARIS,
    store,
  });
  assert.equal(answer.intent, 'find');
  assert.ok(answer.companies.length >= 1);
  assert.ok(answer.companies.every((company) => company.sector === 'food'));
  assert.match(answer.answer, /Paris/);
  assert.ok(answer.view);
  assert.equal(answer.stats.total >= 1, true);
  store.close();
});

test('the target answer ranks buyer segments and explains the fit', async () => {
  const store = storeWithDemo();
  const answer = await answerBusinessQuestion({
    message:
      'je suis une entreprise qui vend du chocolat, qui sont mes cibles ?',
    at: PARIS,
    store,
  });
  assert.equal(answer.intent, 'targets');
  assert.ok(answer.stats.segments.length >= 1);
  const sectors = answer.stats.segments.map((segment) => segment.sector);
  assert.ok(sectors.includes('hospitality') || sectors.includes('retail'));
  assert.ok(answer.companies.length >= 1);
  assert.ok(answer.companies[0].score > 0);
  assert.ok(answer.companies[0].reasons.length > 0);
  assert.match(answer.answer, /Marché adressable|marché adressable/i);
  store.close();
});

test('a target score rewards sector fit, proximity and a complete record', () => {
  const profile = {
    sector: 'food',
    segments: [
      { sector: 'hospitality', weight: 0.95, why: 'hôtels et restaurants' },
    ],
  };
  const near = scoreTarget(
    {
      id: 'a',
      sector: 'hospitality',
      lat: 48.86,
      lon: 2.35,
      completeness: 80,
      phone: '+33100000000',
    },
    profile,
    PARIS,
  );
  const far = scoreTarget(
    {
      id: 'b',
      sector: 'hospitality',
      lat: -33.8,
      lon: 151.2,
      completeness: 10,
    },
    profile,
    PARIS,
  );
  assert.ok(near.score > far.score);
  assert.equal(near.distanceKm, 0);
});

test('no stored company and no reachable registry answers with the queued-task note', async () => {
  const store = openBusinessStore({ file: ':memory:' });
  const queued = [];
  const answer = await answerBusinessQuestion({
    message: 'je cherche les chocolatiers de ma ville',
    at: { lat: 0, lon: 0 },
    store,
    agents: { queue: (task) => queued.push(task) },
  });
  assert.equal(answer.companies.length, 0);
  assert.match(answer.answer, /agent 1/i);
  assert.equal(queued.length, 1);
  store.close();
});

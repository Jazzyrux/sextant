import test from 'node:test';
import assert from 'node:assert/strict';
import { openBusinessStore } from '../agents/store.js';
import { createIntel } from './index.js';

function bookStore() {
  const store = openBusinessStore({ file: ':memory:' });
  store.upsert({
    source: 'test',
    id: 'a',
    name: 'Boulangerie Martin',
    sector: 'food',
    city: 'Lyon',
    country: 'FR',
    employees: 8,
    revenue: 400_000,
    revenueBasis: 'reported',
    completeness: 75,
    description: 'Boulangerie artisanale.',
    products: 'pain, viennoiserie',
    services: 'livraison',
    director: 'Jeanne Martin',
  });
  store.upsert({
    source: 'test',
    id: 'b',
    name: 'Pâtisserie Durand',
    sector: 'food',
    city: 'Lyon',
    country: 'FR',
    employees: 9,
    revenue: 380_000,
    completeness: 60,
    description: 'Pâtisserie fine.',
    products: 'gâteau',
  });
  store.upsert({
    source: 'test',
    id: 'demo',
    name: 'Démonstration',
    sector: 'food',
    city: 'Paris',
    country: 'FR',
    employees: 999,
    demo: true,
    description: 'À exclure.',
  });
  return store;
}

test('the intel layer builds and stores both dedicated study kinds', () => {
  const book = bookStore();
  const intel = createIntel({
    env: { GEV_INTEL_DB: ':memory:' },
    getBook: () => book,
  });
  try {
    const quantitative = intel.createStudy({
      kind: 'quantitative',
      subject: { type: 'sector', sector: 'food' },
    });
    assert.equal(quantitative.kind, 'quantitative');
    assert.equal(quantitative.study.scope.companies, 2);
    assert.equal(quantitative.study.scope.excludedDemos, 1);
    assert.equal(quantitative.counters.quantitative, 1);
    assert.equal(quantitative.counters.total, 1);

    const qualitative = intel.createStudy({
      kind: 'qualitative',
      subject: { type: 'company', id: 'a' },
    });
    assert.equal(qualitative.kind, 'qualitative');
    assert.equal(qualitative.study.scope.companies, 1);
    assert.equal(qualitative.counters.qualitative, 1);
    assert.equal(qualitative.counters.total, 2);

    const listing = intel.studies({ limit: 10 });
    assert.equal(listing.studies.length, 2);
    assert.equal(listing.counters.total, 2);
    assert.equal(intel.study(qualitative.id).study.kind, 'qualitative');
    assert.equal(intel.study('missing'), null);
    assert.throws(
      () =>
        intel.createStudy({ kind: 'predictive', subject: { type: 'company' } }),
      /Type d’étude inconnu/,
    );
  } finally {
    intel.close();
    book.close();
  }
});

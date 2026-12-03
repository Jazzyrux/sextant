import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQualitativeStudy,
  buildQuantitativeStudy,
  buildStudy,
} from './studyModel.js';

const rows = [
  {
    id: 'a',
    name: 'Boulangerie Martin',
    city: 'Lyon',
    sector: 'food',
    employees: 10,
    revenue: 1000,
    revenueBasis: 'reported',
    completeness: 82,
    description: 'Boulangerie artisanale de quartier.',
    products: 'pain, baguette',
    services: 'livraison',
    director: 'Jeanne Martin',
    phone: '0400000000',
    website: 'https://martin.test',
  },
  {
    id: 'b',
    name: 'Pâtisserie Durand',
    city: 'Paris',
    sector: 'food',
    employees: null,
    revenue: 2000,
    revenueBasis: 'estimated',
    completeness: 64,
    description: 'Pâtisserie fine.',
    products: 'gâteau',
    services: null,
    director: null,
    email: 'contact@durand.test',
  },
  {
    id: 'demo',
    name: 'Démonstration',
    city: 'Paris',
    sector: 'food',
    employees: 999,
    revenue: 999_999,
    demo: true,
    description: 'Ne doit jamais entrer dans les compteurs.',
  },
];

const graph = {
  subjectKey: 'sector:food',
  subject: { type: 'sector', sector: 'food', label: 'Alimentation' },
  metrics: { employees: 10, revenue: 1000, revenueBasis: 'reported' },
  neighbours: [{ name: 'Pâtisserie Durand', score: 0.8, shared: ['secteur'] }],
  ml: {
    dimensions: [
      { dimension: 'hr', status: 'attached' },
      { dimension: 'finance', status: 'missing' },
    ],
  },
  missing: ['finance'],
};

test('quantitative studies count real rows and keep the missing denominator', () => {
  const study = buildQuantitativeStudy({
    subject: { type: 'sector', sector: 'food' },
    graph,
    rows,
  });
  assert.equal(study.kind, 'quantitative');
  assert.equal(study.scope.companies, 2);
  assert.equal(study.scope.excludedDemos, 1);
  assert.equal(study.summary.employeesTotal, 10);
  assert.equal(study.summary.revenueTotal, 3000);
  assert.equal(study.summary.revenueKnown, 2);
  assert.equal(study.summary.revenueAverage, 1500);
  assert.equal(study.summary.revenueMedian, 1500);
  assert.equal(study.summary.revenueReported, 1);
  assert.equal(study.summary.revenueEstimated, 1);
  assert.equal(study.coverage.employees.rate, 0.5);
  assert.equal(study.coverage.revenue.rate, 1);
  assert.ok(study.top.every((row) => row.name !== 'Démonstration'));
  assert.deepEqual(study.dimensions.missing, ['finance']);
  assert.equal(study.basis, 'observed + derived');
});

test('qualitative studies read declared text without inventing sentiment', () => {
  const study = buildQualitativeStudy({
    subject: { type: 'sector', sector: 'food' },
    graph,
    rows,
  });
  assert.equal(study.kind, 'qualitative');
  assert.equal(study.scope.companies, 2);
  assert.equal(study.profiles.length, 2);
  assert.equal(study.profiles[0].name, 'Boulangerie Martin');
  assert.equal(study.profiles[0].hasContact, true);
  assert.equal(study.coverage.description.count, 2);
  assert.equal(study.coverage.products.count, 2);
  assert.equal(study.coverage.services.count, 1);
  assert.ok(study.terms.some((entry) => entry.term === 'pain'));
  assert.equal(study.basis, 'declared text');
  assert.match(study.method, /Aucun sentiment/);
  assert.ok(!('sentiment' in study));
  assert.ok(study.profiles.every((row) => row.name !== 'Démonstration'));
});

test('an unknown study kind is refused', () => {
  assert.throws(
    () => buildStudy({ kind: 'predictive', graph, rows }),
    /Type d’étude inconnu/,
  );
});

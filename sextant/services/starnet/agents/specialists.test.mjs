import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySpecialists,
  intelligenceCatalog,
  loadSpecialistModel,
  resetSpecialistCache,
  specialistModelInfo,
} from './specialists.js';

test('the specialist artifact is present with measured metrics', () => {
  resetSpecialistCache();
  const model = loadSpecialistModel();
  assert.ok(
    model,
    'specialists.json is missing; run npm run train:specialists',
  );
  const info = specialistModelInfo(model);
  assert.equal(info.available, true);
  assert.equal(info.verticals, 10);
  assert.ok(info.production >= 4);
  assert.match(info.licence, /NLOD/);
  for (const metrics of Object.values(info.metrics)) {
    assert.ok(metrics.f1 >= 0);
    assert.ok(metrics.precision >= 0);
    assert.ok(metrics.recall >= 0);
  }
});

test('the catalogue only prices production detectors', () => {
  const catalog = intelligenceCatalog();
  assert.equal(catalog.base.id, 'sector');
  assert.ok(catalog.base.priceCents > 0);
  assert.ok(catalog.items.length >= 10);
  for (const item of catalog.items) {
    if (item.status === 'production') assert.ok(item.priceCents > 0);
    else assert.equal(item.priceCents, null);
  }
  const bundles = catalog.bundles;
  assert.ok(bundles.length >= 2);
  for (const bundle of bundles) {
    assert.ok(bundle.items.length >= 2);
    assert.ok(bundle.priceCents > 0);
    for (const id of bundle.items)
      assert.equal(
        catalog.items.find((item) => item.id === id)?.status,
        'production',
      );
  }
  assert.equal(catalog.billingConfigured, false);
  assert.match(catalog.note, /Stripe/);
});

test('a real-estate name beats the rest for the real-estate specialist', () => {
  const results = classifySpecialists('NORDIC EIENDOM FORVALTNING AS');
  assert.ok(results.length > 0);
  assert.equal(results[0].id, 'realestate');
  assert.ok(results[0].probability > 0.5);
  assert.equal(results[0].status, 'production');
});

test('a construction name is recognised, and an empty name returns nothing', () => {
  const results = classifySpecialists('OSLO BYGG OG ANLEGG AS');
  assert.equal(results[0].id, 'construction');
  assert.deepEqual(classifySpecialists(''), []);
  assert.deepEqual(classifySpecialists(null), []);
});

test('a lab detector is visible but not sellable', () => {
  const catalog = intelligenceCatalog();
  const lab = catalog.items.filter((item) => item.status === 'lab');
  assert.ok(lab.length > 0);
  for (const item of lab) assert.equal(item.priceCents, null);
});

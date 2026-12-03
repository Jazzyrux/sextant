import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCompanyName,
  loadSectorModel,
  resetSectorModelCache,
  sectorForNace,
  sectorModelInfo,
  tokenizeCompanyName,
} from './sectorModel.js';

test('the trained sector model is present and beats the majority baseline', () => {
  resetSectorModelCache();
  const model = loadSectorModel();
  assert.ok(model, 'sector-model.json is missing; run npm run train:sector');
  const info = sectorModelInfo(model);
  assert.equal(info.available, true);
  assert.ok(info.rows.train > 100_000);
  assert.ok(info.rows.validation > 10_000);
  assert.ok(info.metrics.accuracy > info.metrics.majorityBaseline);
  assert.ok(info.metrics.accuracy >= 0.45, `accuracy ${info.metrics.accuracy}`);
  assert.equal(info.vocabulary, 12000);
  assert.ok(info.classes >= 15);
  assert.match(info.licence, /NLOD/);
});

test('NACE codes map to the app sectors, unknown stays other', () => {
  assert.equal(sectorForNace('10.710'), 'food');
  assert.equal(sectorForNace('43.210'), 'construction');
  assert.equal(sectorForNace('62.010'), 'tech');
  assert.equal(sectorForNace('68.200'), 'realestate');
  assert.equal(sectorForNace('86.210'), 'health');
  assert.equal(sectorForNace(''), 'other');
  assert.equal(sectorForNace('99.999'), 'other');
});

test('the tokenizer is deterministic and keeps bigrams', () => {
  assert.deepEqual(tokenizeCompanyName('SANDNES ELEKTRISKE AS'), [
    'sandnes',
    'elektriske',
    'sandnes_elektriske',
  ]);
  assert.deepEqual(tokenizeCompanyName('  '), []);
  assert.deepEqual(tokenizeCompanyName('A.B. NORDIC'), ['nordic']);
});

test('a known bank name is classified with a confidence and a version', () => {
  const result = classifyCompanyName('DNB BANK ASA');
  assert.equal(result.sector, 'finance');
  assert.ok(result.confidence > 0.8);
  assert.equal(result.modelVersion, loadSectorModel().version);
});

test('an empty name never produces a prediction', () => {
  assert.equal(classifyCompanyName(''), null);
  assert.equal(classifyCompanyName(null), null);
});

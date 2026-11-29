import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './cinq-sujets-mesur-s.js';

describe('cinq-sujets-mesur-s — exports', () => {
  it('expose les constantes attendues', () => {
    assert.ok(Array.isArray(mod.SUBJECT_KEYS), 'SUBJECT_KEYS doit être un tableau');
    assert.deepEqual(mod.SUBJECT_KEYS, [
      'identity',
      'activity',
      'location',
      'contact',
      'financial',
    ]);
    assert.ok(typeof mod.SUBJECT_LABELS === 'object', 'SUBJECT_LABELS doit être un objet');
    assert.deepEqual(mod.SUBJECT_LABELS, {
      identity: 'Identité légale',
      activity: 'Activité économique',
      location: 'Localisation',
      contact: 'Contact',
      financial: 'Données financières',
    });
  });

  it('expose les fonctions attendues', () => {
    assert.equal(typeof mod.measureCorpus, 'function', 'measureCorpus doit être une fonction');
    assert.equal(typeof mod.measureAllCorpora, 'function', 'measureAllCorpora doit être une fonction');
    assert.equal(typeof mod.aggregateMeasurements, 'function', 'aggregateMeasurements doit être une fonction');
  });
});

describe('cinq-sujets-mesur-s — aggregateMeasurements', () => {
  let measurements;

  before(() => {
    measurements = [
      {
        corpusId: 'A',
        totalRecords: 10,
        subjects: { identity: 8, activity: 5, location: 10, contact: 3, financial: 2 },
        coverage: { identity: 0.8, activity: 0.5, location: 1, contact: 0.3, financial: 0.2 },
      },
      {
        corpusId: 'B',
        totalRecords: 5,
        subjects: { identity: 5, activity: 5, location: 0, contact: 5, financial: 0 },
        coverage: { identity: 1, activity: 1, location: 0, contact: 1, financial: 0 },
      },
    ];
  });

  it('aggrège correctement les totaux et les comptes par sujet', () => {
    const agg = mod.aggregateMeasurements(measurements);
    assert.equal(agg.totalRecords, 15);
    assert.deepEqual(agg.subjects, {
      identity: 13,
      activity: 10,
      location: 10,
      contact: 8,
      financial: 2,
    });
  });

  it('calcule la couverture globale pondérée par le nombre total d\'enregistrements', () => {
    const agg = mod.aggregateMeasurements(measurements);
    assert.equal(agg.coverage.identity, 13 / 15);
    assert.equal(agg.coverage.activity, 10 / 15);
    assert.equal(agg.coverage.location, 10 / 15);
    assert.equal(agg.coverage.contact, 8 / 15);
    assert.equal(agg.coverage.financial, 2 / 15);
  });

  it('gère un tableau vide sans erreur', () => {
    const agg = mod.aggregateMeasurements([]);
    assert.equal(agg.totalRecords, 0);
    assert.deepEqual(agg.subjects, {
      identity: 0,
      activity: 0,
      location: 0,
      contact: 0,
      financial: 0,
    });
    assert.deepEqual(agg.coverage, {
      identity: 0,
      activity: 0,
      location: 0,
      contact: 0,
      financial: 0,
    });
  });

  it('gère des mesures avec totalRecords à zéro', () => {
    const agg = mod.aggregateMeasurements([
      { totalRecords: 0, subjects: { identity: 0, activity: 0, location: 0, contact: 0, financial: 0 } },
    ]);
    assert.equal(agg.totalRecords, 0);
    assert.deepEqual(agg.coverage, {
      identity: 0,
      activity: 0,
      location: 0,
      contact: 0,
      financial: 0,
    });
  });
});

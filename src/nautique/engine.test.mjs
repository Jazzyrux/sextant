import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  answerNauticalQuestion,
  applyRights,
  normalizeText,
  vesselKey,
} from './engine.js';
import { REGISTER_FIXTURE, isValidAcn } from './register-fixture.js';

const extract = JSON.parse(
  readFileSync(
    new URL('../../data/nautique/australia-wrecks.json', import.meta.url),
  ),
);
const RECORDS = extract.records;
const DATA_STATE = {
  mode: 'extract',
  label: 'Extrait réel Wikidata (test)',
  fetchedAt: extract.retrievedAt,
};
const ask = (question, options = {}) =>
  answerNauticalQuestion(question, {
    records: RECORDS,
    register: REGISTER_FIXTURE,
    dataState: DATA_STATE,
    ...options,
  });

test('a weather question is refused, never validated', () => {
  const result = ask('Quel temps fait-il à Sydney ?');
  assert.equal(result.verdict, 'hors-domaine');
  assert.ok(result.refusal);
  assert.equal(result.claims.length, 0);
  assert.ok(result.answer.startsWith('Hors périmètre.'));
  assert.ok(result.answer.includes('refusée'));
  assert.equal(result.vessel, null);
});

test('the out-of-domain refusal keeps the perimeter', () => {
  const result = ask('Quelle est la recette du pavlova ?');
  assert.equal(result.verdict, 'hors-domaine');
  assert.ok(result.perimeter.handles.length >= 3);
  assert.ok(result.perimeter.rejects.length >= 3);
  assert.ok(result.answer.includes('cuisine'));
});

test('a real wreck with no register entry answers inconnu, never non-lie', () => {
  const result = ask('Le Batavia est-il lié à une société australienne enregistrée ?', {
    register: null,
  });
  assert.equal(result.verdict, 'inconnu');
  assert.match(result.answer, /^Inconnu\./);
  assert.ok(result.answer.includes('attesté'));
  assert.ok(result.answer.includes('aucun registre australien'));
  assert.ok(result.answer.includes('ni établi ni exclu'));
  assert.ok(result.claims.length >= 2);
  assert.equal(result.fixture.used, false);
  assert.ok(result.unknowns.length >= 1);
  assert.ok(result.unknowns[0].needs.some((need) => need.includes('ASIC')));
  assert.ok(result.unknowns[0].needs.some((need) => need.includes('services/hub')));
});

test('the identity claim carries its source, its identifier and its state', () => {
  const result = ask('Le Batavia est-il lié à une société australienne enregistrée ?', {
    register: null,
  });
  const identity = result.claims.find((claim) => claim.valueLabel === 'Nom');
  assert.ok(identity);
  assert.equal(identity.value, 'Batavia');
  assert.equal(identity.identifier.value, 'wikidata:Q810735');
  assert.equal(identity.source.license, 'CC0-1.0');
  assert.equal(identity.source.versionDate, '2026-12-09');
  assert.equal(identity.state, 'terminee');
  assert.equal(identity.mask, null);
  assert.equal(identity.source.access, 'public');
  assert.equal(identity.source.redistribution, 'établi');
  assert.equal(identity.source.learning, 'établi');
});

test('every claim carries the three rights and a known state', () => {
  const states = [
    'idee_a_qualifier',
    'a_qualifier',
    'prete',
    'en_cours',
    'bloquee',
    'a_revoir',
    'terminee',
    'abandonnee',
  ];
  for (const question of [
    'Le Batavia est-il lié à une société australienne ?',
    'Le Dunbar est-il lié à une société australienne ?',
    'Le navire Kestrel Star est-il lié à une société ?',
  ]) {
    const result = ask(question);
    for (const claim of result.claims) {
      assert.ok(states.includes(claim.state), `state ${claim.state}`);
      assert.equal(typeof claim.source.access, 'string');
      assert.equal(typeof claim.source.redistribution, 'string');
      assert.equal(typeof claim.source.learning, 'string');
    }
    assert.ok(result.answer.length <= 300, `answer too long: ${result.answer.length}`);
  }
});

test('the fixture-linked case says lie, names the fixture and shows a valid ACN', () => {
  const result = ask('Le Batavia est-il lié à une société australienne enregistrée ?');
  assert.equal(result.verdict, 'lie');
  assert.equal(result.fixture.used, true);
  assert.ok(result.answer.includes('fixture'));
  assert.ok(result.answer.includes('Aucune donnée ASIC réelle'));
  const companyClaim = result.claims.find((claim) => claim.valueLabel === 'Société');
  assert.ok(companyClaim);
  assert.equal(companyClaim.state, 'a_qualifier');
  assert.equal(companyClaim.identifier.type, 'ACN');
  assert.ok(isValidAcn(companyClaim.identifier.value));
  assert.equal(companyClaim.mask, null);
  assert.equal(companyClaim.source.learning, 'a_qualifier');
  const linkClaim = result.claims.find((claim) => claim.valueLabel === 'Lien');
  assert.ok(linkClaim);
  assert.equal(linkClaim.state, 'a_qualifier');
  assert.equal(linkClaim.mask, null);
});

test('an unknown vessel asks for an exact name or a source id', () => {
  const result = ask('Le navire Kestrel Star est-il lié à une société australienne ?');
  assert.equal(result.verdict, 'navire-inconnu');
  assert.ok(result.answer.includes('Kestrel Star'));
  assert.ok(result.answer.includes('identifiant source'));
  assert.equal(result.vessel, null);
  assert.ok(result.unknowns.length >= 1);
});

test('the extract coverage claim uses the real record count, not a hardcoded one', () => {
  const result = ask('Le navire Kestrel Star est-il lié à une société australienne ?');
  const coverage = result.claims.find((claim) => claim.valueLabel === 'Couverture de l’extrait');
  assert.ok(coverage);
  assert.equal(coverage.value, String(RECORDS.length));
  assert.equal(coverage.state, 'terminee');
});

test('a source without the redistribution right shows no raw value', () => {
  const records = RECORDS.map((record) =>
    record.id === 'wikidata:Q810735'
      ? { ...record, rights: { redistribution: 'non établi' } }
      : record,
  );
  const result = ask('Le Batavia est-il lié à une société australienne ?', {
    records,
    register: null,
  });
  const identity = result.claims.find((claim) => claim.valueLabel === 'Nom');
  assert.equal(identity.value, null);
  assert.ok(identity.mask);
  assert.ok(identity.mask.reason.includes('redistribution'));
  assert.equal(identity.source.name, 'Wikidata Query Service');
  assert.equal(identity.source.redistribution, 'non établi');
});

test('applyRights masks only when redistribution is not established', () => {
  const base = {
    value: '123456780',
    source: { name: 'Source de test', redistribution: 'établi' },
  };
  assert.equal(applyRights(base).value, '123456780');
  const masked = applyRights({
    ...base,
    source: { name: 'Source de test', redistribution: 'inconnu' },
  });
  assert.equal(masked.value, null);
  assert.ok(masked.mask.reason.includes('Source de test'));
});

test('the engine is deterministic', () => {
  const first = ask('Le Batavia est-il lié à une société australienne ?');
  const second = ask('Le Batavia est-il lié à une société australienne ?');
  assert.deepEqual(first, second);
});

test('empty or malformed input is refused, not crashed', () => {
  const empty = answerNauticalQuestion(undefined, {});
  assert.equal(empty.verdict, 'hors-domaine');
  const noRecords = answerNauticalQuestion('Le navire Batavia est-il lié ?', { records: null });
  assert.equal(noRecords.verdict, 'navire-inconnu');
  assert.equal(noRecords.claims.length, 1);
  assert.equal(noRecords.claims[0].id, 'asic:jeu');
});

test('a ship prefix and a sinking verb keep an unknown ship in domain', () => {
  const result = ask('Le SS Koombana a-t-il coulé près de Port Hedland ?');
  assert.equal(result.verdict, 'navire-inconnu');
  // The cards cover the published register and the extract, never a ship.
  assert.equal(result.claims.length, 2);
  assert.deepEqual(
    result.claims.map((claim) => claim.id).sort(),
    ['asic:jeu', 'extract:couverture'],
  );
});

test('a location question answers the recorded position, not the register', () => {
  const result = ask('L’épave du Batavia se trouve-t-elle près de Perth ?');
  assert.equal(result.verdict, 'inconnu');
  assert.ok(result.answer.includes('Position connue'));
  const position = result.claims.find((claim) => claim.valueLabel === 'Position');
  assert.ok(position);
  assert.equal(position.value, '-28.491644, 113.791928');
});

test('a ship-history question is refused, not answered as a register link', () => {
  for (const question of [
    'L’épave du HMAS Sydney a-t-elle été retrouvée ?',
    'Le Batavia a-t-il été construit aux Pays-Bas ?',
  ]) {
    const result = ask(question);
    assert.equal(result.verdict, 'hors-domaine');
    assert.equal(result.claims.length, 0);
    assert.ok(result.refusal);
    assert.ok(result.answer.startsWith('Hors périmètre'));
  }
});

test('a company question is not routed to the wreck of the same name', () => {
  const result = ask('L’entreprise Batavia Heritage Surveys existe-t-elle ?');
  assert.equal(result.verdict, 'inconnu');
  assert.equal(result.claims.length, 1);
  assert.equal(result.claims[0].id, 'asic:jeu');
  assert.equal(result.vessel, null);
  assert.ok(result.answer.includes('registre australien réel'));
});

test('a present-owner question stays unknown, never the fixture link', () => {
  const result = ask("Quelle société possède le navire Batavia aujourd'hui ?");
  assert.equal(result.verdict, 'inconnu');
  assert.ok(result.answer.includes('propriétaire actuel'));
  const link = result.claims.find((claim) => claim.valueLabel === 'Propriétaire actuel');
  assert.ok(link);
  assert.equal(link.value, null);
  assert.equal(link.state, 'a_qualifier');
});

test('a count of registered companies is a register question, not a refusal', () => {
  const result = ask('Combien de sociétés sont enregistrées en Australie ?');
  assert.equal(result.verdict, 'inconnu');
  assert.equal(result.claims[0]?.id, 'asic:jeu');
  assert.ok(result.answer.includes('4 468 610'));
});

test('normalisation ignores accents, case and ship prefixes', () => {
  assert.equal(normalizeText('Épave du BATAVIA'), 'epave du batavia');
  assert.equal(vesselKey('HMAS Sydney'), 'sydney');
  assert.equal(vesselKey('SS Iron Crown'), 'iron crown');
});

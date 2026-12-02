import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFields,
  inferFields,
  matchRecord,
  queryLadder,
  readRecords,
  runConnector,
} from './connectorSmith.js';

/**
 * The agent's judgement, pinned: which JSON path is the legal name, which is
 * the registration number, and whether a record really is the company asked
 * for. These are the three decisions that decide whether a learned connector
 * writes facts or nonsense, and none of them may depend on a country.
 */

const BRREG = {
  _embedded: {
    enheter: [
      {
        organisasjonsnummer: '923609016',
        navn: 'EQUINOR ASA',
        organisasjonsform: { kode: 'ASA', beskrivelse: 'Allmennaksjeselskap' },
        forretningsadresse: {
          adresse: ['Forusbeen 50'],
          postnummer: '4035',
          poststed: 'STAVANGER',
          kommune: 'STAVANGER',
        },
        naeringskode1: { kode: '06.100', beskrivelse: 'Utvinning av råolje' },
        antallAnsatte: 21500,
        hjemmeside: 'www.equinor.com',
        stiftelsesdato: '1972-06-18',
      },
    ],
  },
};

test('an answer wrapped in _embedded is read as records, and its paths are named', () => {
  const records = readRecords(BRREG);
  assert.equal(records.length, 1);
  const fields = inferFields(records);
  assert.equal(fields.name, 'navn');
  assert.equal(fields.registration, 'organisasjonsnummer');
  assert.equal(fields.postalCode, 'forretningsadresse.postnummer');
  assert.equal(fields.city, 'forretningsadresse.kommune');
  assert.equal(fields.website, 'hjemmeside');
  assert.equal(fields.employees, 'antallAnsatte');
  // A NACE object is not a name: the inference must not take it for one.
  assert.notEqual(fields.name, 'naeringskode1.beskrivelse');
});

test('a name resemblance is refused when only a generic word is shared', () => {
  const records = [{ name: 'MARIO' }, { name: 'MARIO SURF SCHOOL' }];
  const match = matchRecord({ name: 'MARIO SURF SCHOOL' }, records, {
    name: 'name',
  });
  assert.equal(match.name, 'MARIO SURF SCHOOL');
  const alone = matchRecord({ name: 'MARIO SURF SCHOOL' }, [{ name: 'MARIO' }], {
    name: 'name',
  });
  assert.ok(alone.score < 60, 'a single word is not an identity');
});

test('the query ladder drops the town, the legal form and then widens', () => {
  const terms = queryLadder({
    name: 'ORANGE (ISSY-LES-MOULINEAUX)',
    city: 'ISSY-LES-MOULINEAUX',
  });
  assert.equal(terms[0], 'ORANGE (ISSY-LES-MOULINEAUX)');
  assert.ok(terms.includes('ORANGE'));
  assert.ok(terms.length <= 5);
});

test('a recipe reads only the paths it learned and keeps the source URL', async () => {
  const recipe = {
    country: 'NO',
    crossChecked: true,
    steps: [
      {
        source: 'brreg',
        label: 'Enhetsregisteret',
        url: 'https://data.brreg.no/enhetsregisteret/api/enheter?navn={name}',
        licence: 'NLOD 2.0',
        fields: inferFields(readRecords(BRREG)),
      },
    ],
  };
  const result = await runConnector(
    recipe,
    { name: 'Equinor', city: 'Stavanger', country: 'NO' },
    {
      fetchImpl: async () => ({
        ok: true,
        text: async () => JSON.stringify(BRREG),
      }),
    },
  );
  assert.equal(result.fields.registration, '923609016');
  assert.equal(result.fields.city, 'STAVANGER');
  assert.equal(result.registrationKind, 'organisasjonsnummer');
  assert.equal(result.sources[0].licence, 'NLOD 2.0');
  const patch = applyFields(result, { name: 'Equinor', phone: '+47 51 99 00 00' });
  assert.equal(patch.registration, '923609016');
  assert.equal(patch.phone, undefined, 'an established phone stays');
  assert.equal(patch.website, 'www.equinor.com');
});

test('a recipe learned on one specimen cannot fill an identity', async () => {
  const recipe = {
    country: 'JE',
    crossChecked: false,
    verifiedOn: null,
    steps: [
      {
        source: 'gleif',
        url: 'https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]={name}',
        fields: { name: 'attributes.entity.legalName.name' },
      },
    ],
  };
  let called = 0;
  const result = await runConnector(
    recipe,
    { name: "DONNA'S BOUTIQUE", country: 'JE' },
    {
      fetchImpl: async () => {
        called += 1;
        return { ok: true, text: async () => JSON.stringify(BRREG) };
      },
    },
  );
  assert.deepEqual(result.fields, {});
  assert.equal(result.crossChecked, false);
  assert.match(result.error, /non recoupée/);
  // The register is not even queried: there is nothing to fill with it.
  assert.equal(called, 0);
});

test('a record that does not carry the name is not accepted', async () => {
  const recipe = {
    country: 'NO',
    crossChecked: true,
    steps: [
      {
        source: 'brreg',
        url: 'https://data.brreg.no/enhetsregisteret/api/enheter?navn={name}',
        fields: { name: 'navn', registration: 'organisasjonsnummer' },
      },
    ],
  };
  const result = await runConnector(
    recipe,
    { name: 'Boulangerie Martin', country: 'NO' },
    {
      fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify(BRREG) }),
    },
  );
  assert.deepEqual(result.fields, {});
  assert.equal(result.steps[0].error, 'Nom non confirmé');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { identityColumns, identityKeys, nameKeyOf } from './identity.js';
import { findMergeClusters, resolveGolden } from './merge.js';
import { normalizeName } from './dedupe.js';
import { openBusinessStore } from './store.js';

const keys = (row) => Object.fromEntries(identityKeys(row).map((k) => [k.kind, k.key]));

test('a French SIREN and a Brazilian CNPJ never produce the same key', () => {
  const fr = keys({ country: 'FR', source: 'sirene', sourceId: '123456789' });
  const br = keys({ country: 'BR', source: 'cnpj', sourceId: '12345678901234' });
  assert.equal(fr.siren, 'siren:FR:123456789');
  assert.equal(br.cnpj, 'cnpj:BR:12345678901234');
  assert.equal(fr.cnpj, undefined);
  assert.equal(br.siren, undefined);
});

test('a national number is only read inside its own country', () => {
  // Nine digits means SIREN in France and nothing at all in Australia.
  assert.equal(keys({ country: 'AU', sourceId: '123456789' }).siren, undefined);
  assert.ok(keys({ country: 'AU', sourceId: '12345678901' }).abn);
});

test('an LEI is read from the identifier, the evidence or a registry URL', () => {
  assert.equal(
    keys({ country: 'FR', sourceId: '529900T8BM49AURSDO55' }).lei,
    'lei:529900T8BM49AURSDO55',
  );
  assert.equal(
    keys({ country: 'FR', evidence: { lei: '529900t8bm49aursdo55' } }).lei,
    'lei:529900T8BM49AURSDO55',
  );
  assert.equal(
    keys({ country: 'FR', registryUrl: 'https://api.gleif.org/lei-records/5493001KJTIIGC8Y1R12' }).lei,
    'lei:5493001KJTIIGC8Y1R12',
  );
});

test('a phone key carries the country so two countries never collide', () => {
  const fr = keys({ country: 'FR', phone: '+33 4 72 00 00 00' });
  const br = keys({ country: 'BR', phone: '+55 11 4720 0000' });
  // Same nine significant digits, two different lines: the country is part of
  // the key, otherwise Paris and São Paulo would merge on a coincidence.
  assert.equal(fr.phone, 'tel:FR:472000000');
  assert.equal(br.phone, 'tel:BR:147200000');
  assert.notEqual(fr.phone, br.phone);
});

test('a name key exists only when a place can confirm it later', () => {
  assert.equal(
    nameKeyOf({ country: 'FR', name: 'Boulangerie Martin' }, normalizeName),
    null,
  );
  assert.ok(
    nameKeyOf(
      { country: 'FR', name: 'Boulangerie Martin', city: 'Lyon', postalCode: '69003' },
      normalizeName,
    ),
  );
  assert.equal(
    nameKeyOf({ country: 'FR', name: 'Sans nom', address: '1 rue X' }, normalizeName),
    null,
  );
});

test('identity columns fill a missing siren from the published identifier', () => {
  assert.deepEqual(identityColumns({ country: 'FR', sourceId: '123456789' }), {
    siren: '123456789',
  });
  // An existing value was published by a register: never overwritten.
  assert.deepEqual(
    identityColumns({ country: 'FR', sourceId: '123456789', siren: '987654321' }),
    {},
  );
});

test('SIRENE, GLEIF and a directory converge on one golden row', () => {
  const store = openBusinessStore({ file: ':memory:' });
  const rows = [
    {
      id: 'sirene:123456789',
      source: 'sirene',
      sourceId: '123456789',
      name: 'ACME INDUSTRIE',
      legalName: 'ACME INDUSTRIE',
      country: 'FR',
      city: 'Lyon',
      postalCode: '69003',
      address: '1 rue de la Paix',
      completeness: 55,
    },
    {
      id: 'gleif:5493001KJTIIGC8Y1R12',
      source: 'gleif',
      sourceId: '5493001KJTIIGC8Y1R12',
      name: 'Acme Industrie SAS',
      country: 'FR',
      city: 'Lyon',
      postalCode: '69003',
      registration: '123456789',
      website: 'https://www.acme.fr',
      completeness: 40,
    },
    {
      id: 'annuaire:42',
      source: 'annuaire',
      sourceId: '42',
      name: 'ACME INDUSTRIE',
      country: 'FR',
      city: 'Lyon',
      postalCode: '69003',
      // Same site, another spelling: the host is what identifies it.
      website: 'https://www.acme.fr/',
      phone: '+33 4 72 00 00 00',
      completeness: 30,
    },
  ];
  for (const row of rows) store.upsert(row);
  try {
    const clusters = findMergeClusters([...store.iterate()].flat());
    assert.equal(clusters.length, 1, 'the three rows are one company');
    assert.equal(clusters[0].rows.length, 3);
    const { golden, aliases } = resolveGolden(clusters[0].rows);
    store.consolidate({ golden, aliases });
    assert.equal(store.count(), 1);
    assert.equal(store.mergeStats().aliases, 2);
    const kept = store.get(golden.id);
    assert.equal(kept.legalName, 'ACME INDUSTRIE');
    assert.equal(kept.website, 'https://www.acme.fr');
    assert.equal(kept.phone, '+33 4 72 00 00 00');
    assert.equal(store.alias('annuaire:42').companyId, golden.id);
  } finally {
    store.close();
  }
});

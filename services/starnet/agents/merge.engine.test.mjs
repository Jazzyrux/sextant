import assert from 'node:assert/strict';
import test from 'node:test';
import * as mergeApi from './merge.js';
import {
  addressSimilarity,
  findMergeClusters,
  mergeBook,
  resolveGolden,
  websiteHost,
} from './merge.js';
import { openBusinessStore } from './store.js';

function book(rows) {
  const store = openBusinessStore({ file: ':memory:' });
  for (const row of rows) store.upsert(row);
  return store;
}

test('two sources describing one LEI become one golden row', () => {
  const store = book([
    {
      id: 'gleif:x',
      source: 'gleif',
      sourceId: '529900T8BM49AURSDO55',
      name: 'ACME HOLDING SAS',
      legalName: 'ACME HOLDING SAS',
      country: 'FR',
      city: 'Lyon',
      address: '1 rue de la Paix',
      registry: 'GLEIF',
      completeness: 60,
    },
    {
      id: 'mcp:x',
      source: 'mcp',
      sourceId: '529900t8bm49aursdo55',
      name: 'Acme Holding',
      country: 'FR',
      city: 'Lyon',
      phone: '+33 4 72 00 00 00',
      website: 'https://www.acme.fr/a-propos',
      completeness: 35,
    },
  ]);
  try {
    const report = mergeBook(store);
    assert.equal(report.clusters, 1);
    assert.equal(report.absorbed, 1);
    assert.equal(store.count(), 1);
    // The register won the id and the legal name, the tool filled what it had.
    const golden = store.get('gleif:x');
    assert.ok(golden, 'the best row keeps its id');
    assert.equal(golden.legalName, 'ACME HOLDING SAS');
    assert.equal(golden.phone, '+33 4 72 00 00 00');
    assert.equal(golden.website, 'https://www.acme.fr/a-propos');
    // Provenance is not lost: the absorbed id still resolves to the golden.
    const aliases = store.aliases('gleif:x');
    assert.equal(aliases.length, 1);
    assert.equal(aliases[0].id, 'mcp:x');
    assert.equal(store.alias('mcp:x').companyId, 'gleif:x');
    assert.equal(store.mergeStats().aliases, 1);
    assert.ok(golden.evidence.merged.length === 1);
  } finally {
    store.close();
  }
});

test('an LEI carried by evidence joins two sources, and the report counts it', () => {
  const store = book([
    {
      id: 'gleif:lei',
      source: 'gleif',
      sourceId: '969500VE80HQVNGV8X92',
      name: 'ACME HOLDING',
      country: 'FR',
      city: 'Lyon',
      completeness: 50,
    },
    {
      id: 'annuaire:1',
      source: 'annuaire',
      sourceId: '123456789',
      name: 'Acme Holding SAS',
      country: 'FR',
      city: 'Lyon',
      address: '1 rue de la Paix',
      evidence: { lei: '969500VE80HQVNGV8X92', siren: '123456789' },
    },
  ]);
  try {
    const report = mergeBook(store);
    assert.equal(report.clusters, 1, 'the LEI alone is enough');
    assert.equal(report.reasons.lei, 1);
    assert.equal(report.carriers.lei, 2, 'two rows quote the same LEI');
    assert.equal(report.keys.lei, 1, 'one distinct LEI key');
    assert.equal(report.links.lei, 1, 'one link made by that key');
    assert.equal(store.count(), 1);
  } finally {
    store.close();
  }
});

test('an LEI quoted in a registry URL is read too', () => {
  const { identifiers } = mergeApi;
  const keys = identifiers({
    source: 'mcp',
    name: 'Acme',
    registryUrl: 'https://api.gleif.org/api/v1/lei-records/969500VE80HQVNGV8X92',
  });
  assert.ok(keys.some((entry) => entry.kind === 'lei' && entry.key.endsWith('969500VE80HQVNGV8X92')));
});

test('same name in the same town merges, in another town does not', () => {
  const store = book([
    {
      id: 'a',
      source: 'brreg',
      name: 'Boulangerie Martin',
      country: 'FR',
      city: 'Nantes',
      postalCode: '44000',
      phone: '+33 2 40 00 00 01',
    },
    {
      id: 'b',
      source: 'annuaire',
      name: 'BOULANGERIE MARTIN',
      country: 'FR',
      city: 'Nantes',
      postalCode: '44000',
      website: 'boulangerie-martin.fr',
      employees: 4,
    },
    {
      id: 'c',
      source: 'annuaire',
      name: 'Boulangerie Martin',
      country: 'FR',
      city: 'Rennes',
      postalCode: '35000',
    },
  ]);
  try {
    const report = mergeBook(store, { dryRun: true });
    assert.equal(report.clusters, 1);
    assert.equal(report.absorbed, 1);
    assert.equal(store.count(), 3, 'a dry run writes nothing');

    mergeBook(store);
    assert.equal(store.count(), 2, 'Nantes merged, Rennes kept apart');
    const nantes = store.get('a');
    assert.equal(nantes.employees, 4);
    assert.equal(nantes.website, 'boulangerie-martin.fr');
    assert.ok(store.get('c'));
  } finally {
    store.close();
  }
});

test('a shared phone joins two spellings, a shared name alone does not', () => {
  const store = book([
    {
      id: 'p1',
      source: 'demo',
      name: 'Garage Duval',
      country: 'FR',
      city: 'Lille',
      phone: '03 20 00 00 00',
    },
    {
      id: 'p2',
      source: 'mcp',
      name: 'GARAGE DUVAL ET FILS',
      country: 'FR',
      city: 'Lille',
      phone: '+33 3 20 00 00 00',
    },
    { id: 'n1', source: 'demo', name: 'Conseil', country: 'FR', city: 'Lyon' },
    { id: 'n2', source: 'demo', name: 'Conseil', country: 'FR', city: 'Nice' },
  ]);
  try {
    const clusters = findMergeClusters(
      store.search({ limit: 100, country: 'FR' }),
    );
    assert.equal(clusters.length, 1);
    assert.deepEqual(clusters[0].reasons, ['phone']);
    assert.equal(store.count(), 4);
  } finally {
    store.close();
  }
});

test('the golden record prefers the strongest source for each field', () => {
  const rows = [
    {
      id: 'low',
      source: 'mcp',
      name: 'Acme',
      country: 'FR',
      city: 'Lyon',
      website: 'acme.fr',
      description: 'court',
      completeness: 90,
    },
    {
      id: 'high',
      source: 'sirene',
      name: 'ACME SAS',
      legalName: 'ACME SAS',
      country: 'FR',
      city: 'Lyon',
      description: 'la description du registre, plus longue',
      completeness: 40,
    },
  ];
  const { golden, aliases } = resolveGolden(rows);
  assert.equal(golden.id, 'low', 'the most complete row is the golden id');
  assert.equal(golden.legalName, 'ACME SAS', 'only the register has it');
  assert.equal(golden.website, 'acme.fr');
  assert.equal(golden.fieldSources.description, 'sirene');
  assert.equal(aliases.length, 1);
});

test('a shared domain or switchboard never merges two branches', () => {
  const rows = [
    {
      id: 'g1',
      source: 'demo',
      name: 'Smart Fit Tecamac',
      country: 'MX',
      city: 'Tecámac',
      address: 'Av. Juárez 123',
      website: 'smartfit.com.mx',
      phone: '55 5555 5555',
    },
    {
      id: 'g2',
      source: 'demo',
      name: 'Smart Fit Cuautitlan',
      country: 'MX',
      city: 'Cuautitlán',
      address: 'Av. Juárez 456',
      website: 'smartfit.com.mx',
      phone: '55 5555 5555',
    },
  ];
  assert.deepEqual(findMergeClusters(rows), []);
});

test('the same company from two sources merges on domain and address', () => {
  const rows = [
    {
      id: 'a1',
      source: 'annuaire',
      name: 'Boulangerie Martin',
      country: 'FR',
      city: 'Nantes',
      address: '1 rue de la Paix',
      website: 'boulangerie-martin.fr',
    },
    {
      id: 'a2',
      source: 'sirene',
      name: 'BOULANGERIE MARTIN SARL',
      country: 'FR',
      city: 'Nantes',
      address: '1 RUE DE LA PAIX',
      website: 'https://www.boulangerie-martin.fr',
    },
  ];
  const clusters = findMergeClusters(rows);
  assert.equal(clusters.length, 1);
  assert.ok(clusters[0].reasons.includes('domain'));
});

test('addresses are compared on their words, not their punctuation', () => {
  assert.equal(addressSimilarity('1 rue de la Paix', '1 RUE DE LA PAIX'), 1);
  assert.ok(addressSimilarity('Av. Juárez 123', 'Av. Juárez 456') < 0.6);
  assert.equal(addressSimilarity(null, 'x'), 0);
});

test('a website host is comparable across spellings', () => {
  assert.equal(websiteHost('HTTPS://WWW.Acme.FR/contact'), 'acme.fr');
  assert.equal(websiteHost('acme.fr'), 'acme.fr');
  assert.equal(websiteHost('pas un domaine'), null);
  assert.equal(websiteHost(''), null);
});

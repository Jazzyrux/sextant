import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_REQUIRED,
  AUDIT_DATE,
  KEYLESS_SOURCES,
  LIVE_KEYLESS_SOURCES,
  keylessCoverage,
  keylessSourcesFor,
  nationalKeylessSources,
  probeKeylessSources,
} from './keylessSources.js';
import {
  aresCompany,
  brasilCompany,
  brregCompany,
  prhCompany,
  REGISTRIES,
  secCompany,
} from './registries.js';
import { WORLD_REGISTERS } from './worldRegisters.js';

test('every keyless source is https, unique and carries its audit', () => {
  const ids = new Set();
  for (const entry of KEYLESS_SOURCES) {
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    ids.add(entry.id);
    assert.equal(entry.keyless, true);
    assert.match(entry.endpoint, /^https:\/\//);
    assert.match(entry.probeUrl, /^https:\/\//);
    assert.equal(entry.verified.status, 200, `${entry.id} was not reachable`);
    assert.equal(
      entry.verified.date ?? AUDIT_DATE,
      AUDIT_DATE,
      `${entry.id} has no audit date`,
    );
    assert.ok(entry.provides.length > 0);
    assert.ok(entry.note.length > 20);
  }
  assert.ok(KEYLESS_SOURCES.length >= 20);
});

test('a country gets the global sources plus its own national ones', () => {
  const norway = keylessSourcesFor('NO').map((entry) => entry.id);
  assert.ok(norway.includes('gleif'));
  assert.ok(norway.includes('wikidata'));
  assert.ok(norway.includes('brreg'));
  assert.ok(!norway.includes('annuaire'));
  // VIES is European VAT: it has no business being offered for Norway.
  assert.ok(!norway.includes('vies'));
  assert.ok(keylessSourcesFor('FR').some((entry) => entry.id === 'vies'));
  assert.deepEqual(
    nationalKeylessSources('NO').map((entry) => entry.id),
    // The search, the record by number and the officers: the agent chains the
    // first into the other two to fill level 0 completely.
    ['brreg', 'brreg-detail', 'brreg-roles'],
  );
  assert.deepEqual(
    nationalKeylessSources('FR')
      .map((entry) => entry.id)
      .sort(),
    ['annuaire', 'data-gouv-fr'],
  );
});

test('coverage counts countries, not the global sources', () => {
  const coverage = keylessCoverage();
  assert.equal(coverage.auditDate, AUDIT_DATE);
  assert.deepEqual(coverage.world, ['gleif', 'wikidata']);
  assert.deepEqual(coverage.regional, ['vies']);
  assert.ok(coverage.countriesCount >= 15);
  assert.equal(Object.keys(coverage.countries).length, coverage.countriesCount);
  assert.ok(!coverage.countries.world);
  assert.ok(coverage.byKind.api >= 10);
  assert.ok(coverage.accountRequired >= 5);
});

test('every catalogue country exists in the world register directory', () => {
  const codes = new Set(WORLD_REGISTERS.map((entry) => entry.country));
  for (const entry of KEYLESS_SOURCES) {
    if (['world', 'EU'].includes(entry.scope)) continue;
    assert.ok(codes.has(entry.scope), `${entry.id} has no register entry`);
  }
});


test('live keyless layers are audited successes and stay out of the company book', () => {
  assert.ok(LIVE_KEYLESS_SOURCES.length >= 40, `live rows: ${LIVE_KEYLESS_SOURCES.length}`);
  const companyIds = new Set(KEYLESS_SOURCES.map((entry) => entry.id));
  for (const entry of LIVE_KEYLESS_SOURCES) {
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.match(entry.endpoint, /^(https|wss|mqtts):\/\//);
    assert.ok(entry.licence.length > 0, entry.id);
    assert.ok(entry.auditedAt, `${entry.id} has no audit date`);
    assert.ok(!companyIds.has(entry.id), `${entry.id} leaked into the company registers`);
  }
  assert.equal(keylessCoverage().liveLayers, LIVE_KEYLESS_SOURCES.length);
});

test('account-required sources name the refusal and a keyless alternative', () => {
  const ids = new Set(KEYLESS_SOURCES.map((entry) => entry.id));
  for (const entry of ACCOUNT_REQUIRED) {
    assert.ok(entry.requires.length > 3);
    assert.ok(entry.evidence.length > 3);
    if (entry.alternative) assert.ok(ids.has(entry.alternative));
  }
});

test('the live audit reports a failure instead of throwing', async () => {
  let call = 0;
  const report = await probeKeylessSources({
    timeoutMs: 50,
    fetchImpl: async (url) => {
      call += 1;
      if (url.includes('brreg')) throw new Error('offline');
      if (url.includes('ares'))
        return { ok: false, status: 503, text: async () => '' };
      return { ok: true, status: 200, text: async () => '' };
    },
  });
  assert.equal(call, KEYLESS_SOURCES.length);
  assert.equal(report.total, KEYLESS_SOURCES.length);
  // Every Brreg endpoint and ARES fail in this fake; nothing else does.
  const broken = KEYLESS_SOURCES.filter(
    (entry) => entry.id.startsWith('brreg') || entry.id === 'ares',
  ).length;
  assert.equal(report.reachable, KEYLESS_SOURCES.length - broken);
  assert.equal(
    report.results.find((result) => result.id === 'brreg').error,
    'offline',
  );
  assert.equal(
    report.results.find((result) => result.id === 'ares').status,
    503,
  );
});

test('the national connectors map a foreign record into the book shape', () => {
  const norway = brregCompany({
    organisasjonsnummer: '923609016',
    navn: 'EQUINOR ASA',
    forretningsadresse: {
      adresse: ['Forusbeen 50'],
      postnummer: '4035',
      poststed: 'STAVANGER',
    },
    naeringskode1: { kode: '06.100', beskrivelse: 'Utvinning av råolje' },
    antallAnsatte: 21231,
    stiftelsesdato: '1972-09-18',
    hjemmeside: 'www.equinor.com',
    organisasjonsform: { kode: 'ASA', beskrivelse: 'Allmennaksjeselskap' },
  });
  assert.equal(norway.source, 'brreg');
  assert.equal(norway.sourceId, '923609016');
  assert.equal(norway.country, 'NO');
  assert.equal(norway.city, 'STAVANGER');
  assert.equal(norway.employees, 21231);
  assert.equal(norway.founded, 1972);
  assert.match(norway.website, /equinor\.com/);

  const finland = prhCompany({
    businessId: { value: '0194099-3', registrationDate: '1978-06-09' },
    names: [
      { name: 'Old Name Oy', type: '1', registrationDate: '2017-12-31' },
      { name: 'New Name Oy', type: '1', registrationDate: '2024-07-16' },
    ],
    addresses: [
      {
        type: 1,
        street: 'Arkadiankatu',
        buildingNumber: '6',
        postCode: '00100',
        postOffices: [{ city: 'HELSINKI', languageCode: '1' }],
      },
    ],
    mainBusinessLine: {
      type: '86950',
      descriptions: [
        { languageCode: '3', description: 'Physiotherapy activities' },
      ],
    },
    companyForms: [
      {
        type: '16',
        descriptions: [{ languageCode: '3', description: 'Limited company' }],
      },
    ],
    tradeRegisterStatus: '4',
  });
  assert.equal(finland.name, 'New Name Oy');
  assert.equal(finland.sourceId, '0194099-3');
  assert.equal(finland.city, 'HELSINKI');
  assert.equal(finland.industry, '86950');
  assert.equal(finland.founded, 1978);

  const czech = aresCompany({
    ico: '27074358',
    obchodniJmeno: 'Asseco Central Europe, a.s.',
    sidlo: {
      kodStatu: 'CZ',
      nazevKraje: 'Hlavní město Praha',
      nazevObce: 'Praha',
      psc: 14000,
      textovaAdresa: 'Budějovická 778/3a, 14000 Praha 4',
    },
    czNace2008: ['620'],
    datumVzniku: '2003-08-06',
    dic: 'CZ27074358',
  });
  assert.equal(czech.country, 'CZ');
  assert.equal(czech.postalCode, '14000');
  assert.equal(czech.industry, '620');
  assert.equal(czech.evidence.dic, 'CZ27074358');

  const brazil = brasilCompany({
    cnpj: '33000167000101',
    razao_social: 'PETROLEO BRASILEIRO S A PETROBRAS',
    municipio: 'RIO DE JANEIRO',
    uf: 'RJ',
    cep: '20031170',
    logradouro: 'AVENIDA REPUBLICA DO CHILE',
    numero: '65',
    bairro: 'CENTRO',
    cnae_fiscal_descricao: 'Extração de petróleo e gás natural',
    descricao_situacao_cadastral: 'ATIVA',
    data_inicio_atividade: '1953-10-03',
  });
  assert.equal(brazil.sourceId, '33000167000101');
  assert.equal(brazil.region, 'RJ');
  assert.equal(brazil.city, 'RIO DE JANEIRO');

  const listed = secCompany({
    cik: 320193,
    ticker: 'AAPL',
    name: 'Apple Inc.',
  });
  assert.equal(listed.sourceId, '0000320193');
  assert.equal(listed.country, 'US');
  assert.match(listed.registryUrl, /CIK=0000320193/);
});

test('the keyless connectors are declared to the runner', () => {
  for (const id of ['brreg', 'prh', 'ares', 'brasilapi', 'sec']) {
    const entry = REGISTRIES.find((registry) => registry.id === id);
    assert.ok(entry, `${id} missing from REGISTRIES`);
    assert.equal(entry.keyless, true);
    assert.equal(entry.available(), true);
  }
});

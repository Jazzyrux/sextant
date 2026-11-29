import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Readable } from 'node:stream';
import {
  CensusSkip,
  importBulkProduct,
  jsonArrayObjects,
  mapAustraliaAbn,
  mapAustraliaAsic,
  mapCanada,
  mapChile,
  mapCnpj,
  mapEstonia,
  mapJapan,
  mapUkraine,
  mapPrh,
  mapSingapore,
  mapSirene,
  mapTaiwan,
  parseCsvLine,
} from './censusImporters.js';

const product = (id) => ({
  id,
  label: id,
  operator: 'Test register',
  url: 'https://example.test/register',
  licence: 'Test licence',
});

test('CSV parsing keeps quoted commas and doubled quotes', () => {
  assert.deepEqual(parseCsvLine('a,"b,c","d""e"'), ['a', 'b,c', 'd"e']);
});

test('SIRENE keeps the legal unit identity and does not invent an address', () => {
  const company = mapSirene(
    {
      siren: '123456789',
      denominationUniteLegale: 'ACME FRANCE',
      dateCreationUniteLegale: '2019-04-01',
      activitePrincipaleUniteLegale: '62.01Z',
      trancheEffectifsUniteLegale: '12',
      categorieJuridiqueUniteLegale: '5710',
      etatAdministratifUniteLegale: 'A',
    },
    product('sirene'),
  );
  assert.equal(company.sourceId, '123456789');
  assert.equal(company.name, 'ACME FRANCE');
  assert.equal(company.country, 'FR');
  assert.equal(company.founded, 2019);
  assert.equal(company.address, null);
  assert.equal(company.city, null);
});

test('Canada maps the federal corporation columns', () => {
  const company = mapCanada(
    {
      'Corporation number': '8284083',
      'Corporate name - form 1': 'Superior HVAC Inc.',
      'City/town': 'Hamilton',
      'Province/territory': 'ON',
      'Postal code': 'L8W 3A9',
      Street: '6 DeSantis Crt.',
      Status: 'Active',
    },
    product('canada-federal'),
  );
  assert.equal(company.sourceId, '8284083');
  assert.equal(company.country, 'CA');
  assert.equal(company.city, 'Hamilton');
  assert.equal(company.region, 'ON');
});

test('Estonia maps the basic register and keeps the registry code', () => {
  const company = mapEstonia(
    {
      nimi: 'Näidis OÜ',
      ariregistri_kood: '16752073',
      ettevotja_oiguslik_vorm: 'Osaühing',
      ettevotja_staatus_tekstina: 'Registrisse kantud',
      ettevotja_esmakande_kpv: '05.06.2023',
      ettevotja_aadress: 'Regati pst 12',
      asukoht_ettevotja_aadressis: 'Pirita linnaosa, Tallinn',
      indeks_ettevotja_aadressis: '11911',
      ads_normaliseeritud_taisaadress: 'Harju maakond, Tallinn, Regati pst 12',
    },
    product('estonia-ariregister'),
  );
  assert.equal(company.sourceId, '16752073');
  assert.equal(company.country, 'EE');
  assert.equal(company.founded, 2023);
  assert.equal(company.status, 'Registrisse kantud');
});

test('ABN maps the XML record without inventing a street address', () => {
  const company = mapAustraliaAbn(
    '<ABR recordLastUpdatedDate="20180216" replaced="N"><ABN status="ACT" ABNStatusFromDate="19991101">11000000948</ABN><EntityType><EntityTypeInd>PUB</EntityTypeInd><EntityTypeText>Australian Public Company</EntityTypeText></EntityType><MainEntity><NonIndividualName type="MN"><NonIndividualNameText>QBE INSURANCE (INTERNATIONAL) LTD</NonIndividualNameText></NonIndividualName><BusinessAddress><AddressDetails><State>NSW</State><Postcode>2000</Postcode></AddressDetails></BusinessAddress></MainEntity></ABR>',
    product('australia-abn'),
  );
  assert.equal(company.sourceId, '11000000948');
  assert.equal(company.country, 'AU');
  assert.equal(company.name, 'QBE INSURANCE (INTERNATIONAL) LTD');
  assert.equal(company.region, 'NSW');
  assert.equal(company.postalCode, '2000');
  assert.equal(company.status, 'active');
});

test('ASIC maps the tab-separated company register', () => {
  const company = mapAustraliaAsic(
    {
      'Company Name': 'LOVINI HOLDINGS PTY LTD',
      ACN: '000000019',
      Type: 'APTY',
      Status: 'REGD',
      'Date of Registration': '08/01/1990',
      'Previous State of Registration': 'NSW',
      'Current Name': 'MONAKA PTY LTD',
    },
    product('australia-asic'),
  );
  assert.equal(company.sourceId, '000000019');
  assert.equal(company.country, 'AU');
  assert.equal(company.legalName, 'MONAKA PTY LTD');
  assert.equal(company.founded, 1990);
});

test('Singapore maps UEN entities without inventing a street address', () => {
  const company = mapSingapore(
    {
      uen: '201201936C',
      entity_name: 'MILLENNIUM AUTOMATION & SYSTEMS PTE. LTD.',
      uen_status_desc: 'Deregistered',
      entity_type_desc: 'Local Company',
      uen_issue_date: '2012-01-26',
      reg_street_name: 'BENCOOLEN STREET',
      reg_postal_code: '189648',
    },
    product('singapore-acra'),
  );
  assert.equal(company.sourceId, '201201936C');
  assert.equal(company.country, 'SG');
  assert.equal(company.postalCode, '189648');
  assert.equal(company.address, 'BENCOOLEN STREET');
});

test('Taiwan converts the ROC calendar instead of treating it as 1911', () => {
  const company = mapTaiwan(
    {
      統一編號: '38965019',
      營業人名稱: '原味商行',
      設立日期: '1040413',
      組織別名稱: '獨資',
      營業地址: '南投縣',
    },
    product('taiwan-tax'),
  );
  assert.equal(company.founded, 2015);
  assert.equal(company.country, 'TW');
  assert.equal(company.name, '原味商行');
});

test('PRH reads the English business line and the business id', () => {
  const company = mapPrh(
    {
      businessId: { value: '0184194-4', registrationDate: '1978-03-15' },
      names: [{ name: 'Asunto Oy Vaasan Suvikartano' }],
      mainBusinessLine: {
        type: '68202',
        descriptions: [
          { languageCode: '1', description: 'Hallinta' },
          { languageCode: '3', description: 'Operating of dwellings' },
        ],
      },
      companyForms: [
        {
          descriptions: [
            { languageCode: '3', description: 'Housing corporation' },
          ],
        },
      ],
    },
    product('prh-ytj'),
  );
  assert.equal(company.sourceId, '0184194-4');
  assert.equal(company.industry, 'Operating of dwellings');
  assert.equal(company.legalForm, 'Housing corporation');
  assert.equal(company.founded, 1978);
});

test('the JSON array streamer yields objects without loading the array', async () => {
  const rows = [];
  for await (const row of jsonArrayObjects(
    Readable.from(['[{"a":1},{"a":2},{"a":3}]']),
  ))
    rows.push(row);
  assert.deepEqual(rows, [{ a: 1 }, { a: 2 }, { a: 3 }]);
});

test('a CSV product imports through a local file and respects the limit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-csv-'));
  const csv = [
    'Corporation number,Corporate name - form 1,City/town,Province/territory,Status',
    '1,One Inc.,Montreal,QC,Active',
    '2,Two Inc.,Toronto,ON,Active',
    '3,Three Inc.,Laval,QC,Active',
  ].join('\n');
  const input = join(directory, 'canada.csv');
  const dbPath = join(directory, 'census.sqlite');
  writeFileSync(input, csv);
  try {
    const result = await importBulkProduct('canada-federal', {
      download: input,
      dbPath,
      limit: 2,
    });
    assert.equal(result.product, 'canada-federal');
    assert.equal(result.read, 2);
    assert.equal(result.written, 2);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM companies').get().n, 2);
    db.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an import without a limit reads the whole file and never calls itself capped', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-full-'));
  const csv = [
    'Corporation number,Corporate name - form 1,City/town,Province/territory,Status',
    '1,One Inc.,Montreal,QC,Active',
    '2,Two Inc.,Toronto,ON,Active',
    '3,Three Inc.,Laval,QC,Active',
  ].join('\n');
  const input = join(directory, 'canada.csv');
  const dbPath = join(directory, 'census.sqlite');
  writeFileSync(input, csv);
  try {
    const all = await importBulkProduct('canada-federal', {
      download: input,
      dbPath,
      limit: 0,
    });
    assert.equal(all.read, 3);
    assert.equal(all.written, 3);
    assert.equal(all.truncated, false);
    assert.equal(all.limit, null);

    const capped = await importBulkProduct('canada-federal', {
      download: input,
      dbPath,
      limit: 2,
    });
    assert.equal(capped.truncated, true);
    assert.equal(capped.limit, 2);
    assert.equal(capped.read, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a skip resumes after the rows already loaded', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-skip-'));
  const csv = [
    'Corporation number,Corporate name - form 1,City/town,Province/territory,Status',
    '1,One Inc.,Montreal,QC,Active',
    '2,Two Inc.,Toronto,ON,Active',
    '3,Three Inc.,Laval,QC,Active',
  ].join('\n');
  const input = join(directory, 'canada.csv');
  const dbPath = join(directory, 'census.sqlite');
  writeFileSync(input, csv);
  try {
    const result = await importBulkProduct('canada-federal', {
      download: input,
      dbPath,
      skip: 2,
    });
    assert.equal(result.read, 1);
    assert.equal(result.truncated, false);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM companies').get().n, 1);
    db.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Chile, Japan and Ukraine keep their real national identifiers', () => {
  const chile = mapChile(
    {
      RUT: '78325576-6',
      'Razon Social': 'Fexdi SPA',
      'Comuna Social': 'VALPARAISO',
      'Region Social': '5',
      'Codigo de sociedad': 'SpA',
      'Fecha de registro (ultima firma)': '01-01-2026',
    },
    product('chile-res'),
  );
  assert.equal(chile.sourceId, '78325576-6');
  assert.equal(chile.country, 'CL');
  assert.equal(chile.founded, 2026);

  const japan = mapJapan(
    {
      name: 'テスト株式会社',
      corporateNumber: '1234567890123',
      prefectureName: '東京都',
      cityName: '千代田区',
      streetNumber: '1-2',
      postalCode: '100-0001',
    },
    product('japan-nta'),
  );
  assert.equal(japan.sourceId, '1234567890123');
  assert.equal(japan.country, 'JP');
  assert.equal(japan.region, '東京都');

  const ukraine = mapUkraine(
    '<SUBJECT><NAME>ТОВ «Тест»</NAME><EDRPOU>12345678</EDRPOU><STAN>зареєстровано</STAN><REGISTRATION>21.10.2025; 21.10.2025; 400</REGISTRATION></SUBJECT>',
    product('ukraine-edr'),
  );
  assert.equal(ukraine.sourceId, '12345678');
  assert.equal(ukraine.country, 'UA');
  assert.equal(ukraine.founded, 2025);
});

test('CNPJ maps the company base without inventing an address', () => {
  const company = mapCnpj(
    ['12345678', 'ACME BRASIL LTDA', '2062', '49', '100000', '01', ''],
    product('cnpj'),
  );
  assert.equal(company.sourceId, '12345678');
  assert.equal(company.country, 'BR');
  assert.equal(company.name, 'ACME BRASIL LTDA');
  assert.equal(company.address, null);
});

test('an unsupported product is explicit, never silently empty', async () => {
  await assert.rejects(
    () => importBulkProduct('netherlands-kvk', { dbPath: ':memory:' }),
    (error) => error instanceof CensusSkip && error.code === 'needs-adapter',
  );
});

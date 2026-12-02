import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BULK_AUDIT_DATE,
  BULK_BLOCKED,
  BULK_DIRECTORIES,
  brazilLatest,
  bulkAccounts,
  bulkCoverage,
  bulkDirectoriesFor,
  companiesHouseLatest,
  fetchHttps,
  resolveBulkDownload,
} from './bulkDirectories.js';

test('every bulk directory is https, unique and carries its licence', () => {
  const ids = new Set();
  for (const entry of BULK_DIRECTORIES) {
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    ids.add(entry.id);
    assert.match(entry.url, /^https:\/\//, `${entry.id} url`);
    assert.match(entry.download.url, /^https:\/\//, `${entry.id} download`);
    assert.ok(
      ['direct', 'page', 'api'].includes(entry.access),
      `${entry.id} access`,
    );
    assert.ok(entry.fields.length >= 3, `${entry.id} fields`);
    assert.ok(entry.licence.length > 2, `${entry.id} licence`);
    assert.ok(entry.note.length > 40, `${entry.id} note`);
    assert.match(entry.verified.date, /^\d{4}-\d{2}-\d{2}$/, `${entry.id} audit`);
    assert.ok(
      entry.verified.date <= BULK_AUDIT_DATE,
      `${entry.id} audit date is after the catalogue audit`,
    );
    assert.ok(
      entry.country === 'world' || /^[A-Z]{2}$/.test(entry.country),
      `${entry.id} country`,
    );
  }
  assert.ok(BULK_DIRECTORIES.length >= 20);
  assert.equal(
    BULK_DIRECTORIES.map((entry) => entry.verified.date).sort().at(-1),
    BULK_AUDIT_DATE,
    'the catalogue audit date is the most recent per-entry audit',
  );
});

test('coverage counts countries and access routes without inflating', () => {
  const coverage = bulkCoverage();
  assert.equal(coverage.auditDate, BULK_AUDIT_DATE);
  assert.equal(coverage.total, BULK_DIRECTORIES.length);
  assert.equal(coverage.countriesCount, coverage.countries.length);
  assert.ok(coverage.countriesCount >= 15);
  assert.ok(coverage.direct >= 10);
  assert.equal(
    coverage.direct + coverage.pages + coverage.apis,
    coverage.total,
  );
  assert.deepEqual(coverage.world, ['gleif']);
  assert.ok(coverage.countries.includes('GB'));
  assert.ok(coverage.countries.includes('BR'));
  assert.ok(!coverage.countries.includes('world'));
  assert.equal(coverage.blocked, BULK_BLOCKED.length);
});

test('owner-funded accounts are reported configured without a value', () => {
  const empty = bulkAccounts({});
  assert.equal(empty.length, BULK_BLOCKED.length);
  assert.ok(empty.every((entry) => entry.funding === 'owner'));
  assert.ok(empty.every((entry) => entry.configured === false));
  assert.ok(
    empty.every((entry) =>
      entry.env.every((name) => /^[A-Z0-9_]+$/.test(name)),
    ),
  );
  const configured = bulkAccounts({
    OPENCORPORATES_API_TOKEN: 'set',
    ZEFIX_USERNAME: 'set',
    ZEFIX_PASSWORD: 'set',
  });
  assert.equal(
    configured.find((entry) => entry.id === 'opencorporates').configured,
    true,
  );
  assert.equal(
    configured.find((entry) => entry.id === 'switzerland-zefix-bulk')
      .configured,
    true,
  );
  assert.equal(
    configured.find((entry) => entry.id === 'california-sos').configured,
    false,
  );
});

test('a country gets its own bulk files plus the worldwide one', () => {
  const uk = bulkDirectoriesFor('gb').map((entry) => entry.id);
  assert.ok(uk.includes('companieshouse'));
  assert.ok(uk.includes('gleif'));
  assert.ok(!uk.includes('sirene'));
  assert.deepEqual(
    bulkDirectoriesFor('ZZ').map((entry) => entry.id),
    ['gleif'],
  );
});

test('the Companies House page resolves to its newest monthly file', () => {
  const html = `
    <a href="/BasicCompanyDataAsOneFile-2026-09-01.zip">Sep</a>
    <a href="/BasicCompanyData-2026-10-01-part1_7.zip">Oct part</a>
    <a href="/BasicCompanyDataAsOneFile-2026-10-01.zip">Oct</a>`;
  assert.deepEqual(companiesHouseLatest(html), {
    date: '2026-10-01',
    url: 'https://download.companieshouse.gov.uk/BasicCompanyDataAsOneFile-2026-10-01.zip',
  });
  assert.equal(companiesHouseLatest('<html>maintenance</html>'), null);
});

test('the CNPJ index resolves to its newest monthly directory', () => {
  const html = `
    <a href="2026-01/">2026-01</a>
    <a href="2026-02/">2026-02</a>
    <a href="../">Parent directory</a>`;
  assert.deepEqual(brazilLatest(html), {
    month: '2026-02',
    url: 'https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/2026-02/',
  });
  assert.equal(brazilLatest('<html></html>'), null);
});

test('the CNPJ WebDAV share resolves the newest Empresas ZIPs', async () => {
  let calls = 0;
  const resolved = await resolveBulkDownload('cnpj', {
    fetchImpl: async () => {
      calls += 1;
      return {
        ok: true,
        status: 207,
        text: async () =>
          calls === 1
            ? '<d:href>/public.php/webdav/2026-09/</d:href><d:href>/public.php/webdav/2026-10/</d:href>'
            : '<d:href>/public.php/webdav/2026-10/Empresas0.zip</d:href><d:href>/public.php/webdav/2026-10/Empresas1.zip</d:href>',
      };
    },
  });
  assert.equal(resolved.kind, 'index');
  assert.equal(resolved.month, '2026-10');
  assert.deepEqual(
    resolved.files.map((file) => file.name),
    ['Empresas0.zip', 'Empresas1.zip'],
  );
  assert.ok(resolved.auth);
});

test('the resolver follows the page instead of hard-coding a filename', async () => {
  const resolved = await resolveBulkDownload('companieshouse', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        '<a href="/BasicCompanyDataAsOneFile-2026-11-01.zip">file</a>',
    }),
  });
  assert.equal(resolved.kind, 'file');
  assert.equal(resolved.date, '2026-11-01');
  assert.match(resolved.url, /BasicCompanyDataAsOneFile-2026-11-01\.zip$/);
});

test('the Estonian page resolves to the basic CSV ZIP', async () => {
  const resolved = await resolveBulkDownload('estonia-ariregister', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        '<a href="/sites/default/files/avaandmed/ettevotja_rekvisiidid__lihtandmed.csv.zip">CSV</a>',
    }),
  });
  assert.equal(resolved.kind, 'file');
  assert.match(resolved.url, /ettevotja_rekvisiidid__lihtandmed\.csv\.zip$/);
});

test('the ABN CKAN package resolves to all split ZIP resources', async () => {
  const resolved = await resolveBulkDownload('australia-abn', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          result: {
            resources: [
              {
                name: 'Bulk Extract Schema',
                format: 'XML',
                url: 'https://example.test/schema.xsd',
              },
              {
                name: 'ABN Bulk Extract Part 2',
                format: 'ZIP',
                url: 'https://example.test/public_split_11_20.zip',
                size: 2,
              },
              {
                name: 'ABN Bulk Extract Part 1',
                format: 'ZIP',
                url: 'https://example.test/public_split_1_10.zip',
                size: 1,
              },
            ],
          },
        }),
    }),
  });
  assert.equal(resolved.kind, 'index');
  assert.deepEqual(
    resolved.files.map((file) => file.name),
    ['ABN Bulk Extract Part 1', 'ABN Bulk Extract Part 2'],
  );
});

test('the ASIC CKAN package resolves to its latest ZIP resource', async () => {
  const resolved = await resolveBulkDownload('australia-asic', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          result: {
            resources: [
              {
                name: 'Company Dataset - Current',
                format: 'ZIP',
                url: 'https://example.test/company_202611.zip',
                last_modified: '2026-11-09T13:53:06',
              },
            ],
          },
        }),
    }),
  });
  assert.equal(resolved.kind, 'file');
  assert.equal(resolved.url, 'https://example.test/company_202611.zip');
});

test('data.gouv resources prefer Parquet and use the current URL', async () => {
  const resolved = await resolveBulkDownload('sirene', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        resources: [
          {
            title: 'Sirene CSV',
            format: 'csv',
            url: 'https://example.test/sirene.csv',
            last_modified: '2026-11-01',
          },
          {
            title: 'Sirene Parquet',
            format: 'parquet',
            url: 'https://example.test/sirene.parquet',
            last_modified: '2026-11-02',
            filesize: 1234,
          },
        ],
      }),
    }),
  });
  assert.equal(resolved.url, 'https://example.test/sirene.parquet');
  assert.equal(resolved.format, 'parquet');
  assert.equal(resolved.bytes, 1234);
});

test('a direct entry needs no network at all', async () => {
  const resolved = await resolveBulkDownload('brreg-enheter', {
    fetchImpl: async () => {
      throw new Error('network should not be called');
    },
  });
  assert.equal(resolved.kind, 'direct');
  assert.match(resolved.url, /enheter\/lastned\/csv$/);
});

test('a non-https download is refused before any request', async () => {
  await assert.rejects(
    () => fetchHttps('http://example.test/file.csv'),
    /must use https/,
  );
});

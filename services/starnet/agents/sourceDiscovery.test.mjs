import test from 'node:test';
import assert from 'node:assert/strict';
import {
  candidateKey,
  discoverSources,
  parseCkanResults,
  probeDiscovered,
} from './sourceDiscovery.js';

const portal = {
  id: 'au',
  label: 'data.gov.au',
  url: 'https://data.gov.au/data/api/3/action/package_search',
};

function payload() {
  return {
    result: {
      results: [
        {
          title: 'ASIC - Company Dataset',
          name: 'asic-company-dataset',
          notes: 'All companies registered with ASIC',
          license_title: 'CC BY 3.0 AU',
          organization: { title: 'ASIC' },
          tags: [{ name: 'companies' }],
          resources: [
            {
              name: 'CSV',
              format: 'CSV',
              url: 'https://example.test/company.csv',
            },
            {
              name: 'FTP',
              format: 'CSV',
              url: 'http://example.test/company.csv',
            },
          ],
        },
        {
          title: 'Aircraft leasing companies income',
          name: 'aircraft-leasing',
          notes: 'companies',
          resources: [{ url: 'https://example.test/leasing.csv' }],
        },
        {
          title: 'Company register',
          name: 'no-resource',
          resources: [],
        },
      ],
    },
  };
}

test('CKAN results keep relevant datasets with an https resource', () => {
  const found = parseCkanResults(payload(), portal);
  assert.equal(found.length, 1);
  assert.equal(found[0].title, 'ASIC - Company Dataset');
  assert.equal(found[0].resources.length, 1);
  assert.equal(found[0].resources[0].url, 'https://example.test/company.csv');
  assert.equal(found[0].organisation, undefined);
  assert.equal(found[0].organization, 'ASIC');
});

test('candidate keys deduplicate across terms without dropping the portal', () => {
  const [candidate] = parseCkanResults(payload(), portal);
  assert.equal(candidateKey(candidate), 'au:asic-company-dataset');
});

test('discovery merges repeated matches and records portal failures', async () => {
  const calls = [];
  const report = await discoverSources({
    portals: [
      portal,
      {
        ...portal,
        id: 'ca',
        label: 'open.canada.ca',
        url: 'https://open.canada.ca/data/api/3/action/package_search',
      },
    ],
    terms: ['company register', 'business register'],
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('open.canada.ca')) return { ok: false, status: 503 };
      return { ok: true, json: async () => payload() };
    },
  });
  assert.equal(calls.length, 4);
  assert.equal(report.candidates.length, 1);
  assert.deepEqual(report.candidates[0].matchedTerms, [
    'company register',
    'business register',
  ]);
  assert.equal(report.errors.length, 2);
  assert.equal(report.errors[0].status, 503);
});

test('the probe reports a status instead of assuming the file exists', async () => {
  const [candidate] = parseCkanResults(payload(), portal);
  const ok = await probeDiscovered(candidate, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'text/csv']]),
    }),
  });
  assert.equal(ok.probe.ok, true);
  assert.equal(ok.probe.status, 200);
  const failed = await probeDiscovered(candidate, {
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(failed.probe.ok, false);
  assert.match(failed.probe.error, /offline/);
});

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  discoverCountryDatasets,
  portalsForCountry,
} from './portalDiscovery.js';

function withPortals(portals, run) {
  const directory = mkdtempSync(join(tmpdir(), 'portals-'));
  const file = join(directory, 'world-portals.json');
  writeFileSync(file, JSON.stringify({ version: 1, portals }));
  const previous = process.env.GEV_WORLD_PORTALS;
  process.env.GEV_WORLD_PORTALS = file;
  try {
    return run(directory);
  } finally {
    if (previous === undefined) delete process.env.GEV_WORLD_PORTALS;
    else process.env.GEV_WORLD_PORTALS = previous;
    rmSync(directory, { recursive: true, force: true });
  }
}

const portal = {
  id: 'test-portal',
  title: 'Portail de test',
  url: 'https://example.test',
  countryCode: 'FR',
  apiType: 'CKAN API',
  apiEndpoint: 'https://example.test/api/3',
  apiCandidates: ['https://example.test/api/3/action/package_search'],
};

test('a country team finds datasets on its own portal', async () => {
  await withPortals([portal], async () => {
    assert.equal(portalsForCountry('FR').length, 1);
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          result: {
            results: [
              {
                name: 'population-communes',
                title: 'Population des communes',
                license_title: 'Licence Ouverte',
                organization: { title: 'INSEE' },
                resources: [
                  {
                    id: 'r1',
                    name: 'population.csv',
                    format: 'CSV',
                    url: 'https://example.test/data/population.csv',
                  },
                  {
                    id: 'r2',
                    name: 'carte.pdf',
                    format: 'PDF',
                    url: 'https://example.test/data/carte.pdf',
                  },
                ],
              },
            ],
          },
        }),
        { status: 200 },
      );
    const found = await discoverCountryDatasets({
      country: 'FR',
      fetchImpl,
      limit: 3,
    });
    assert.equal(found.portals, 1);
    assert.equal(found.term, 'population');
    assert.equal(found.candidates.length, 1);
    const [candidate] = found.candidates;
    assert.equal(candidate.kind, 'dataset');
    assert.equal(candidate.country, 'FR');
    assert.equal(candidate.endpoint, 'https://example.test/data/population.csv');
    assert.equal(candidate.licence, 'Licence Ouverte');
    assert.match(candidate.id, /^portal:test-portal:/);
  });
});

test('a portal that does not answer is reported, not invented', async () => {
  await withPortals([portal], async () => {
    const fetchImpl = async () => new Response('nope', { status: 503 });
    const found = await discoverCountryDatasets({ country: 'FR', fetchImpl });
    assert.equal(found.candidates.length, 0);
    assert.equal(found.errors.length, 1);
    assert.match(found.errors[0], /illisible|HTTP 503/);
  });
});

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  discoverDivisions,
  divisionQuery,
  importOsmBusinesses,
  parseDivisionElements,
  parseOsmBusinesses,
  parseOsmXmlElements,
} from './administrativeDivisions.js';
import { openBusinessStore } from './store.js';

test('the division query asks Overpass for one explicit administrative level', () => {
  const query = divisionQuery('fr', 'department', 10);
  assert.match(query, /ISO3166-1"="FR"/);
  assert.match(query, /admin_level"="6"/);
  assert.match(query, /out tags center 10/);
});

test('a public states catalogue is used when Overpass is unreachable', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'divisions-catalog-'));
  try {
    const fetchImpl = async (url) => ({
      ok: true,
      json: async () =>
        String(url).includes('states.json')
          ? [
              {
                id: 1,
                name: 'Andorra la Vella',
                country_code: 'AD',
                latitude: '42.5',
                longitude: '1.5',
              },
            ]
          : { elements: [] },
    });
    const areas = await discoverDivisions('AD', {
      level: 'state',
      fetchImpl,
      timeoutMs: 50,
      cacheDir: directory,
    });
    assert.equal(areas.length, 1);
    assert.equal(areas[0].name, 'Andorra la Vella');
    assert.equal(areas[0].source, 'countries-states-cities');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('relations without a name are not turned into fake divisions', () => {
  const divisions = parseDivisionElements({
    elements: [
      {
        type: 'relation',
        id: 1,
        tags: { name: 'Occitanie' },
        center: { lat: 43.5, lon: 2.1 },
      },
      { type: 'relation', id: 2, tags: {} },
      { type: 'node', id: 3, tags: { name: 'A node' } },
    ],
  });
  assert.equal(divisions.length, 1);
  assert.equal(divisions[0].name, 'Occitanie');
  assert.equal(divisions[0].osmId, '1');
  assert.equal(divisions[0].level, 'state');
});

test('OSM businesses are explicitly partial, never register records', () => {
  const companies = parseOsmBusinesses(
    {
      elements: [
        {
          type: 'node',
          id: 42,
          lat: 48.85,
          lon: 2.35,
          tags: {
            name: 'Atelier Test',
            office: 'company',
            website: 'https://example.test',
            'addr:city': 'Paris',
            'addr:postcode': '75001',
            'addr:street': 'Rue Test',
            'addr:housenumber': '1',
          },
        },
        { type: 'node', id: 43, tags: { shop: 'bakery' } },
      ],
    },
    { id: 'city:1', name: 'Paris', level: 'city', country: 'FR' },
    { country: 'FR' },
  );
  assert.equal(companies.length, 1);
  assert.equal(companies[0].source, 'osm-subdivision');
  assert.equal(companies[0].country, 'FR');
  assert.equal(companies[0].evidence.coverage, 'osm-partial');
  assert.equal(companies[0].confidence, 'low');
  assert.equal(companies[0].website, 'https://example.test');
});

test('the OSM map fallback reads named nodes from XML', () => {
  const elements = parseOsmXmlElements(
    '<osm><node id="7" lat="48.8" lon="2.3"><tag k="name" v="Atelier &amp; Test"/><tag k="office" v="company"/></node><node id="8" lat="48.8" lon="2.3"/></osm>',
  );
  assert.equal(elements.length, 1);
  assert.equal(elements[0].tags.name, 'Atelier & Test');
  assert.equal(elements[0].tags.office, 'company');
});

test('an OSM area import writes only to the requested census book', () => {
  const directory = mkdtempSync(join(tmpdir(), 'osm-area-'));
  const dbPath = join(directory, 'census.sqlite');
  try {
    const result = importOsmBusinesses(
      [
        {
          id: 'osm:node:99',
          source: 'osm-subdivision',
          sourceId: 'osm:node:99',
          name: 'Area Company',
          country: 'FR',
          city: 'Paris',
        },
      ],
      { dbPath },
    );
    assert.equal(result.written, 1);
    const store = openBusinessStore({ file: dbPath });
    assert.equal(store.count('WHERE source = ?', ['osm-subdivision']), 1);
    store.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

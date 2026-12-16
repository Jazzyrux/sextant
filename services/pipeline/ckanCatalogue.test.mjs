import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  CKAN_CATALOGUE_HEATMAP_MIN,
  buildCkanCatalogue,
  catalogueEntryOf,
  readableResourceOf,
  renderModeFor,
} from './ckanCatalogue.mjs';
import {
  deriveGeography,
  geocodeCatalogueLocations,
  locationCandidateOf,
  resolveGeocoded,
  validCoordinates,
} from './cataloguePoint.mjs';
import { closeCensus, openCensus } from './ckanCensus/schema.mjs';

const DAY = '2026-12-13T00:00:00.000Z';

function memory() {
  return openCensus({ file: ':memory:' });
}

function insert(db, { id, portal = 'au', resources = [], status = 'connected', points = 0, country = 'AU' }) {
  db.prepare(`
    INSERT INTO census_datasets
      (id, portal, title, organization, licence, url, resources, country,
       status, points, first_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    portal,
    `Jeu ${id}`,
    'Bureau des données',
    'CC BY 4.0',
    `https://example.invalid/dataset/${id}`,
    JSON.stringify(resources),
    country,
    status,
    points,
    DAY,
  );
}

test('un jeu lisible devient une entrée de catalogue complète', () => {
  const entry = catalogueEntryOf(
    {
      id: 'au:1',
      portal: 'au',
      title: 'Bornes de recharge',
      organization: 'Ville de Sydney',
      licence: 'CC BY 4.0',
      url: 'https://example.invalid/dataset/1',
      resources: [{ kind: 'tabular', format: 'CSV', url: 'https://example.invalid/1.csv' }],
      country: 'AU',
      status: 'connected',
      points: 12,
      examined_at: DAY,
    },
    { point: { lat: -33.86, lon: 151.2, name: 'Sydney' } },
  );
  assert.equal(entry.id, 'ckan:au:au:1');
  assert.equal(entry.title, 'Bornes de recharge');
  assert.equal(entry.publisher, 'Ville de Sydney');
  assert.equal(entry.format, 'CSV');
  assert.equal(entry.licence, 'CC BY 4.0');
  assert.equal(entry.url, 'https://example.invalid/1.csv');
  assert.equal(entry.objects, 12);
  assert.equal(entry.geography.basis, 'point-lu');
  assert.equal(entry.geography.point.lat, -33.86);
  assert.equal(entry.render, 'points');
});

test('un jeu sans point reçoit le centre du pays et sa preuve, jamais un refus', () => {
  const entry = catalogueEntryOf({
    id: 'au:2',
    portal: 'au',
    title: 'Annuaire des écoles',
    resources: [{ kind: 'api', format: 'API', url: 'https://example.invalid/api' }],
    country: 'AU',
    status: 'unreadable',
    points: 0,
  });
  assert.ok(entry, 'le jeu reste dans le catalogue');
  assert.equal(entry.geography.basis, 'pays-derive');
  assert.equal(entry.geography.country, 'AU');
  assert.equal(entry.geography.derived, true);
  assert.ok(validCoordinates(entry.geography.point), 'un point est posé');
  assert.equal(entry.geography.proof.kind, 'pays');
  assert.equal(entry.geography.proof.geocoder, 'Natural Earth 1:10m (country-centre)');
  assert.match(entry.geography.proof.precision, /approximatif/);
});

test('un point nul ou (0, 0) n’est jamais présenté comme publié', () => {
  const base = {
    id: 'au:zero',
    portal: 'au',
    title: 'Annuaire des écoles',
    resources: [{ kind: 'api', format: 'API', url: 'https://example.invalid/api' }],
    country: 'AU',
    points: 0,
  };
  for (const point of [
    { lat: null, lon: null },
    { lat: 0, lon: 0 },
    { lat: '', lon: '' },
    { lat: 'abc', lon: 2 },
    { lat: Number.NaN, lon: 151 },
  ]) {
    const entry = catalogueEntryOf(base, { point });
    assert.notEqual(entry.geography.basis, 'point-lu');
    assert.equal(entry.geography.derived, true);
    assert.ok(validCoordinates(entry.geography.point));
  }
});

test('un nom de lieu est géocodé par le géocodeur mondial avec sa preuve', async () => {
  const db = memory();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ckan-catalogue-derived-'));
  try {
    db.prepare(`
      INSERT INTO census_portals (id, label, base, country, status)
      VALUES ('au', 'data.gov.au', 'https://data.gov.au', 'AU', 'complete')
    `).run();
    insert(db, {
      id: 'au:sydney',
      resources: [{ kind: 'tabular', format: 'CSV', url: 'https://example.invalid/1.csv' }],
    });
    db.prepare(`UPDATE census_datasets SET title = ?, organization = ? WHERE id = ?`).run(
      'Bornes de recharge',
      'Ville de Sydney',
      'au:sydney',
    );
    const calls = [];
    const geocoded = await geocodeCatalogueLocations({
      db,
      delayMs: 0,
      geocoder: async ({ query, country }) => {
        calls.push({ query, country });
        return [
          {
            lat: -33.86,
            lon: 151.2,
            name: 'Sydney',
            label: 'Sydney, Nouvelle-Galles du Sud, Australie',
            countryCode: 'AU',
            type: 'city',
          },
        ];
      },
    });
    assert.deepEqual(calls, [{ query: 'Sydney', country: 'AU' }]);
    const result = buildCkanCatalogue({ db, outDir: dir, geocoded });
    assert.equal(result.total, 1);
    const shard = JSON.parse(fs.readFileSync(path.join(dir, 'ckan-au.json'), 'utf8'));
    const geography = shard.entries[0].geography;
    assert.equal(geography.basis, 'point-derive');
    assert.equal(geography.derived, true);
    assert.equal(geography.point.lat, -33.86);
    assert.equal(geography.point.lon, 151.2);
    assert.equal(geography.proof.kind, 'lieu');
    assert.equal(geography.proof.text, 'Ville de Sydney');
    assert.equal(geography.proof.geocoder, 'Nominatim (OpenStreetMap)');
    assert.match(geography.proof.precision, /approximatif/);
  } finally {
    closeCensus(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('une adresse seule est géocodée comme adresse', async () => {
  const row = {
    id: 'fr:adresse',
    portal: 'fr',
    title: 'Registre',
    country: 'FR',
    organization: 'data.gouv.fr',
    extras: {
      address: '10 rue de la Paix',
      city: 'Paris',
    },
  };
  const candidate = locationCandidateOf(row);
  assert.equal(candidate.kind, 'address');
  assert.match(candidate.query, /10 rue de la Paix, Paris/);
  const result = await resolveGeocoded(candidate, {
    country: 'FR',
    row,
    geocoder: async ({ query, country }) => {
      assert.match(query, /10 rue de la Paix/);
      assert.equal(country, 'FR');
      return [
        {
          lat: 48.8698,
          lon: 2.3318,
          name: '10 Rue de la Paix',
          label: '10 Rue de la Paix, Paris, France',
          countryCode: 'FR',
          type: 'house',
        },
      ];
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'adresse');
  assert.match(result.precision, /adresse géocodée/);
});

test('un nom ambigu est départagé par le contexte du jeu, pas par une liste', async () => {
  const springfields = [
    {
      lat: 39.78,
      lon: -89.65,
      name: 'Springfield',
      label: 'Springfield, Illinois, États-Unis',
      countryCode: 'US',
      type: 'city',
    },
    {
      lat: 37.21,
      lon: -93.29,
      name: 'Springfield',
      label: 'Springfield, Missouri, États-Unis',
      countryCode: 'US',
      type: 'city',
    },
  ];
  const candidate = {
    kind: 'place',
    text: 'Springfield',
    original: 'Springfield',
    query: 'Springfield',
  };
  const withContext = await resolveGeocoded(candidate, {
    country: 'US',
    row: { title: 'Données de Springfield, Missouri' },
    geocoder: async () => springfields,
  });
  assert.equal(withContext.ok, true);
  assert.match(withContext.label, /Missouri/);
  const ambiguous = await resolveGeocoded(candidate, {
    country: 'US',
    row: {},
    geocoder: async () => springfields,
  });
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.reason, /ambigu/);
});

test('sans résultat dans le pays, le repli centre du pays dit pourquoi', () => {
  const geography = deriveGeography(
    { country: 'AU', organization: 'Ville de Sydney' },
    { geocoded: new Map([['AU|place|sydney', { ok: false, reason: 'aucun résultat' }]]) },
  );
  assert.equal(geography.basis, 'pays-derive');
  assert.ok(validCoordinates(geography.point));
  assert.match(geography.proof.note, /Ville de Sydney/);
  assert.match(geography.proof.note, /centre du pays/);
});

test('un pays inconnu sans lieu produit un blocage chiffrable, pas un trou', () => {
  const geography = deriveGeography({ id: 'zz:1', country: 'ZZ' });
  assert.equal(geography.basis, 'aucune');
  assert.equal(geography.point, undefined);
  assert.ok(geography.blocked.cause);
  assert.ok(geography.blocked.needed);
});

test('un jeu sans ressource lisible n’entre pas au catalogue', () => {
  assert.equal(
    readableResourceOf([{ kind: 'document', format: 'PDF', url: 'https://example.invalid/a.pdf' }]),
    null,
  );
});

test('un jeu de plus de 5 000 objets se rend en heatmap', () => {
  assert.equal(renderModeFor(CKAN_CATALOGUE_HEATMAP_MIN), 'points');
  assert.equal(renderModeFor(CKAN_CATALOGUE_HEATMAP_MIN + 1), 'heatmap');
  assert.equal(renderModeFor(149_452), 'heatmap');
});

test('buildCkanCatalogue écrit un fichier par couche et son manifeste', () => {
  const db = memory();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ckan-catalogue-'));
  try {
    db.prepare(`
      INSERT INTO census_portals (id, label, base, country, status)
      VALUES ('au', 'data.gov.au', 'https://data.gov.au', 'AU', 'complete')
    `).run();
    insert(db, {
      id: 'au:1',
      resources: [{ kind: 'tabular', format: 'CSV', url: 'https://example.invalid/1.csv' }],
      points: 7,
    });
    db.prepare(`
      INSERT INTO census_points (dataset_id, seq, lat, lon, country, name, properties)
      VALUES ('au:1', 1, -33.86, 151.2, 'AU', 'Sydney', '{}')
    `).run();
    insert(db, {
      id: 'au:2',
      resources: [{ kind: 'document', format: 'PDF', url: 'https://example.invalid/2.pdf' }],
    });
    const result = buildCkanCatalogue({ db, outDir: dir });
    assert.equal(result.total, 1);
    assert.equal(result.layers.length, 1);
    assert.equal(result.layers[0].layer, 'ckan-au');
    assert.equal(result.layers[0].count, 1);
    assert.ok(Array.isArray(result.layers[0].bbox) && result.layers[0].bbox.length === 4);
    assert.equal(result.layers[0].objects, 7);
    assert.equal(result.layers[0].render, 'points');
    assert.equal(result.layers[0].derived, 0);
    assert.equal(result.layers[0].blocked, 0);
    const shard = JSON.parse(fs.readFileSync(path.join(dir, 'ckan-au.json'), 'utf8'));
    assert.equal(shard.entries[0].geography.basis, 'point-lu');
    assert.equal(shard.entries[0].geography.point.name, 'Sydney');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'ckan.json'), 'utf8'));
    assert.equal(manifest.total, 1);
    assert.equal(manifest.layers[0].url, 'data/catalogue/ckan-au.json');
  } finally {
    closeCensus(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

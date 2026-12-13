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

test('un jeu sans point reçoit la forme du pays, jamais un refus', () => {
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
    const shard = JSON.parse(fs.readFileSync(path.join(dir, 'ckan-au.json'), 'utf8'));
    assert.equal(shard.entries[0].geography.point.name, 'Sydney');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'ckan.json'), 'utf8'));
    assert.equal(manifest.total, 1);
    assert.equal(manifest.layers[0].url, 'data/catalogue/ckan-au.json');
  } finally {
    closeCensus(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

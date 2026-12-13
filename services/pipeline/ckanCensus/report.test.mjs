import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildCensusAtlas } from './atlas.mjs';
import {
  censusReport,
  censusReportMarkdown,
  writeCensusReportMarkdown,
} from './report.mjs';
import { closeCensus, openCensus } from '../ckanCensus.mjs';

const NOW = '2026-12-13T12:00:00.000Z';

function seed(db) {
  const portal = db.prepare(`
    INSERT INTO census_portals
      (id, label, base, country, announced, scanned, next_start, pages, status, error, error_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Recensé jusqu'au bout, aucun point : le repli pays est légitime.
  portal.run('fresh', 'Portail sans point', 'https://fresh.example', 'FR', 3, 3, 3, 1, 'complete', null, null, NOW);
  // Recensé jusqu'au bout, un vrai point.
  portal.run('located', 'Portail localisé', 'https://located.example', 'IL', 1, 1, 1, 1, 'complete', null, null, NOW);
  // Un jeu encore en attente : pas de repli.
  portal.run('partial', 'Portail en cours', 'https://partial.example', 'CA', 2, 2, 2, 1, 'complete', null, null, NOW);
  // Portail refusé, raison datée.
  portal.run('refused', 'Portail refusé', 'https://refused.example', 'BR', 2, 2, 2, 1, 'refused', 'HTTP 403 sur package_search', '2026-12-13T09:30:00.000Z', NOW);
  // Forme de pays absente : aucun point possible.
  portal.run('nowhere', 'Portail sans forme', 'https://nowhere.example', 'ZZ', 1, 1, 1, 1, 'complete', null, null, NOW);

  const dataset = db.prepare(`
    INSERT INTO census_datasets (id, portal, title, status, reason, country, points, first_seen, examined_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  dataset.run('fresh:1', 'fresh', 'Jeu sans géo A', 'no-location', 'fiche sans annonce géographique (recensement du portail complet)', 'FR', 0, NOW, NOW);
  dataset.run('fresh:2', 'fresh', 'Jeu sans géo B', 'no-location', 'fiche sans annonce géographique (recensement du portail complet)', 'FR', 0, NOW, NOW);
  dataset.run('fresh:3', 'fresh', 'Fichier mort', 'unreadable', 'HTTP 404', 'FR', 0, NOW, NOW);
  dataset.run('located:1', 'located', 'Communes', 'connected', null, 'IL', 1, NOW, NOW);
  dataset.run('partial:1', 'partial', 'Déjà lu', 'no-location', 'aucune ressource', 'CA', 0, NOW, NOW);
  dataset.run('partial:2', 'partial', 'Pas encore lu', 'pending', null, 'CA', 0, NOW, null);
  dataset.run('refused:1', 'refused', 'Refusé A', 'no-location', 'fiche sans annonce géographique', 'BR', 0, NOW, NOW);
  dataset.run('refused:2', 'refused', 'Refusé B', 'unreadable', 'HTTP 500', 'BR', 0, NOW, NOW);
  dataset.run('nowhere:1', 'nowhere', 'Sans forme', 'no-location', 'fiche sans annonce géographique', 'ZZ', 0, NOW, NOW);

  db.prepare(`
    INSERT INTO census_points (dataset_id, seq, lat, lon, country, name, properties)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('located:1', 1, 32.08, 34.78, 'IL', 'Tel Aviv', '{}');
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'census-report-'));
}

test('un portail complet sans point garde le repli pays, avec ses comptes', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const fresh = atlas.sources.find((source) => source.sourceId === 'ckan-fresh');
    assert.equal(fresh.fallback, true);
    assert.equal(fresh.points, 1);
    assert.match(fresh.fallbackReason, /recensement complet/i);
    const snapshot = JSON.parse(fs.readFileSync(fresh.file, 'utf8'));
    assert.equal(snapshot.count, 1);
    const point = snapshot.points[0];
    assert.equal(point.positionEstimated, true);
    assert.equal(point.positionBasis, 'country-coverage-centroid');
    assert.equal(point.coverage.examined, 3);
    assert.equal(point.coverage.connected, 0);
    assert.equal(point.coverage.screenedNoGeo, 2);
    assert.equal(point.coverage.unreadable, 1);
    assert.ok(point.coverage.scannedAt);
  } finally {
    closeCensus(db);
  }
});

test('un portail complet avec un point ne pose jamais de repli', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const located = atlas.sources.find((source) => source.sourceId === 'ckan-located');
    assert.equal(located.fallback, false);
    assert.equal(located.points, 1);
    assert.equal(located.fallbackReason, null);
    const snapshot = JSON.parse(fs.readFileSync(located.file, 'utf8'));
    assert.equal(snapshot.points[0].name, 'Tel Aviv');
    assert.equal(snapshot.points[0].coverage, undefined);
  } finally {
    closeCensus(db);
  }
});

test('un jeu encore en attente supprime le repli et se dit incomplet', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const outDir = tempDir();
    const atlas = buildCensusAtlas({ db, outDir, now: NOW });
    const partial = atlas.sources.find((source) => source.sourceId === 'ckan-partial');
    assert.equal(partial.fallback, false);
    assert.equal(partial.points, 0);
    assert.equal(partial.pending, 1);
    assert.match(partial.fallbackReason, /1 jeux encore en attente/);
    const snapshot = JSON.parse(fs.readFileSync(partial.file, 'utf8'));
    assert.equal(snapshot.count, 0);
    assert.equal(snapshot.points.length, 0);
    const report = censusReport({ db, atlas });
    const row = report.portals.find((entry) => entry.id === 'partial');
    assert.equal(row.outcome, 'incomplet');
    assert.match(row.reason, /1 jeux encore en attente/);
  } finally {
    closeCensus(db);
  }
});

test('un portail refusé ne pose pas de repli et garde sa raison datée', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const refused = atlas.sources.find((source) => source.sourceId === 'ckan-refused');
    assert.equal(refused.fallback, false);
    assert.equal(refused.points, 0);
    assert.match(refused.fallbackReason, /portail en refused/);
    const report = censusReport({ db, atlas });
    const row = report.portals.find((entry) => entry.id === 'refused');
    // Un refus n'est pas un recensement incomplet : il a sa propre sortie.
    assert.equal(row.outcome, 'refus');
    assert.equal(row.reason, 'HTTP 403 sur package_search');
    assert.equal(row.reasonAt, '2026-12-13T09:30:00.000Z');
  } finally {
    closeCensus(db);
  }
});

test('un pays sans forme connue ne reçoit aucun point et le dit', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const nowhere = atlas.sources.find((source) => source.sourceId === 'ckan-nowhere');
    assert.equal(nowhere.fallback, false);
    assert.match(nowhere.fallbackReason, /aucune forme connue/);
  } finally {
    closeCensus(db);
  }
});

test('le rapport compte les portails par sortie', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const report = censusReport({ db, atlas });
    assert.equal(report.totals.portals, 5);
    assert.equal(report.totals.datasets, 9);
    assert.equal(report.totals.examined, 8);
    assert.equal(report.totals.pending, 1);
    assert.equal(report.totals.withPoints, 1);
    assert.equal(report.totals.withFallback, 1);
    const markdown = censusReportMarkdown(report);
    assert.match(markdown, /\| portail \| jeux \| examinés \| connectés \| points \| sortie \|/);
    assert.match(markdown, /`ckan-located`/);
    assert.match(markdown, /repli pays/);
  } finally {
    closeCensus(db);
  }
});

test('le doc ne reçoit que le bloc entre les marqueurs', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const dir = tempDir();
    const doc = path.join(dir, 'doc.md');
    fs.writeFileSync(
      doc,
      ['# Titre', '', 'avant', '<!-- ckan-census:start -->', 'vieux', '<!-- ckan-census:end -->', 'après', ''].join('\n'),
    );
    const atlas = buildCensusAtlas({ db, outDir: tempDir(), now: NOW });
    const written = writeCensusReportMarkdown({ db, atlas, docsPath: doc });
    assert.equal(written.ok, true);
    const text = fs.readFileSync(doc, 'utf8');
    assert.match(text, /^# Titre\n\navant\n/);
    assert.match(text, /\naprès\n$/);
    assert.doesNotMatch(text, /vieux/);
    assert.match(text, /`ckan-fresh`/);
  } finally {
    closeCensus(db);
  }
});

test('sans marqueurs le doc reste intact', () => {
  const db = openCensus({ file: ':memory:' });
  try {
    seed(db);
    const dir = tempDir();
    const doc = path.join(dir, 'doc.md');
    const original = '# Titre\n\nAucun marqueur ici.\n';
    fs.writeFileSync(doc, original);
    const result = writeCensusReportMarkdown({ db, docsPath: doc });
    assert.equal(result.ok, false);
    assert.match(result.reason, /marqueurs/);
    assert.equal(fs.readFileSync(doc, 'utf8'), original);
  } finally {
    closeCensus(db);
  }
});

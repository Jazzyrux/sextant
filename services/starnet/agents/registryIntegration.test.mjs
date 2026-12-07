import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  integrateCountryDataset,
  pointsFromRegister,
  queryCountryMacroPoints,
  registryFromRecords,
} from './countryMacroIntegration.js';

/**
 * A national register publishes companies, not coordinates. The macro
 * connector refused it for that exact reason, which parked 73 of the 87 French
 * candidates. These tests hold the correction on both sides: a register is
 * recognised, and a table that is neither geo nor register is still refused.
 */

/** One page of `recherche-entreprises.api.gouv.fr`, shaped as it answers. */
const FRENCH_PAGE = {
  results: [
    {
      siren: '380129866',
      nom_complet: 'ORANGE',
      nom_raison_sociale: 'ORANGE',
      siege: { adresse: '111 QUAI DU PRESIDENT ROOSEVELT 92130 ISSY-LES-MOULINEAUX' },
      dirigeants: [{ nom: 'PELLISSIER', prenoms: 'CHRISTEL' }],
      finances: { '2023': { ca: 39719000000 } },
    },
    {
      siren: '552100554',
      nom_complet: 'CARREFOUR',
      dirigeants: [{ nom: 'BONPARD', prenoms: 'ALEXANDRE' }],
      finances: { '2023': { ca: 84000000000 } },
    },
  ],
  total_results: 10000,
};

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'registry-integration-'));
  return { dir, env: { GEV_MACRO_COUNTRIES_DIR: dir } };
}

function fakeFetch(body) {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify(body),
    };
  };
  impl.calls = calls;
  return impl;
}

test('un registre se reconnaît à son identifiant et à son nom, sans coordonnées', () => {
  const registry = registryFromRecords(FRENCH_PAGE.results);
  assert.ok(registry);
  assert.equal(registry.rows, 2);
  assert.equal(registry.fields.id, 'siren');
  assert.equal(registry.fields.name, 'nom_complet');
  // A table that names places but identifies nothing is not a register.
  assert.equal(registryFromRecords([{ commune: 'Lyon', region: 'ARA' }]), null);
  // Neither is a register without names, even with a clean identifier.
  assert.equal(registryFromRecords([{ siren: '380129866' }]), null);
  // The same company twice is one company.
  assert.equal(
    registryFromRecords([...FRENCH_PAGE.results, FRENCH_PAGE.results[0]]).rows,
    2,
  );
});

test('recherche-entreprises.api.gouv.fr s’intègre en lignes, pas en points', async () => {
  const { dir, env } = sandbox();
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = env.GEV_MACRO_COUNTRIES_DIR;
  try {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'source:fr-annuaire-entreprises',
        country: 'FR',
        kind: 'source',
        title: 'Annuaire des entreprises',
        source: 'annuaire-entreprises',
        licence: 'Licence Ouverte 2.0',
        endpoint: 'https://recherche-entreprises.api.gouv.fr/search?q=ORANGE',
      },
      fetchImpl: fakeFetch(FRENCH_PAGE),
      now: 1_700_000_000_000,
    });
    assert.equal(result.ok, true);
    assert.equal(result.registry, true);
    assert.equal(result.rows, 2);
    // No position is invented for a company.
    assert.equal(result.points, 0);
    assert.deepEqual(result.fields, ['siren', 'nom_complet']);

    const file = JSON.parse(readFileSync(join(dir, 'FR.json'), 'utf8'));
    const source = file.sources['source:fr-annuaire-entreprises'];
    assert.equal(source.kind, 'registry');
    assert.equal(source.rows, 2);
    assert.deepEqual(source.points, []);
    assert.equal(source.fields.id, 'siren');
    assert.equal(source.fields.name, 'nom_complet');
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

/** The register's real shape: each seat publishes a coordinate and a commune. */
const LOCATED_ROWS = [
  {
    siren: '380129866',
    nom_complet: 'ORANGE',
    siege: {
      coordonnees: '48.830171856,2.2616941534',
      latitude: '48.830171856',
      longitude: '2.2616941534',
      commune: '92040',
      code_postal: '92130',
      libelle_commune: 'ISSY-LES-MOULINEAUX',
    },
  },
  {
    siren: '552100554',
    nom_complet: 'CARREFOUR',
    siege: {
      coordonnees: '48.8375,2.2631',
      latitude: '48.8375',
      longitude: '2.2631',
      commune: '92040',
      code_postal: '92130',
      libelle_commune: 'ISSY-LES-MOULINEAUX',
    },
  },
  {
    siren: '542051180',
    nom_complet: 'TOTALENERGIES',
    siege: { commune: '92012', libelle_commune: 'BOULOGNE-BILLANCOURT' },
  },
  { siren: '552032534', nom_complet: 'DANONE' },
];

test('un registre localisé devient un point par commune, avec son compte', () => {
  const layer = pointsFromRegister(LOCATED_ROWS, {
    id: 'source:fr-annuaire-entreprises',
    country: 'FR',
    title: 'Annuaire des entreprises',
    source: 'annuaire-entreprises',
    licence: 'Licence Ouverte 2.0',
  });
  // Two companies in Issy are one point; the commune without coordinates and
  // the row without a place are counted, never placed by guesswork.
  assert.equal(layer.points.length, 1);
  assert.equal(layer.placed, 2);
  assert.equal(layer.unplaced, 2);
  const point = layer.points[0];
  assert.equal(point.name, 'ISSY-LES-MOULINEAUX');
  assert.equal(point.metric, 'companies');
  assert.equal(point.value, 2);
  assert.equal(point.population, null);
  assert.equal(point.kind, 'register');
  assert.equal(point.positionBasis, 'dataset:coordinates');
  assert.equal(point.lat, 48.833836);
  assert.equal(point.lon, 2.262397);
  assert.deepEqual(point.samples, ['ORANGE', 'CARREFOUR']);
});

test('les entreprises localisées arrivent dans les points de la couche', async () => {
  const { dir, env } = sandbox();
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = env.GEV_MACRO_COUNTRIES_DIR;
  try {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'source:fr-annuaire-entreprises',
        country: 'FR',
        kind: 'source',
        title: 'Annuaire des entreprises',
        source: 'annuaire-entreprises',
        licence: 'Licence Ouverte 2.0',
        endpoint: 'https://recherche-entreprises.api.gouv.fr/search?q=ORANGE',
      },
      fetchImpl: fakeFetch({ results: LOCATED_ROWS }),
      now: 1_700_000_000_000,
    });
    assert.equal(result.ok, true);
    assert.equal(result.registry, true);
    assert.equal(result.points, 1);
    assert.equal(result.located, 2);
    assert.equal(result.unplaced, 2);
    // The same register now feeds the map, on the common point shape.
    const { points } = queryCountryMacroPoints({ country: 'FR' });
    assert.equal(points.length, 1);
    assert.equal(points[0].metric, 'companies');
    assert.equal(points[0].value, 2);
    assert.equal(points[0].metricLabel, 'entreprises');
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('une table qui n’est ni géo ni registre est toujours refusée', async () => {
  const { dir, env } = sandbox();
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = env.GEV_MACRO_COUNTRIES_DIR;
  try {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'source:fr-not-a-register',
        country: 'FR',
        kind: 'source',
        title: 'Table sans nom ni identifiant',
        endpoint: 'https://example.test/table',
      },
      fetchImpl: fakeFetch({ results: [{ a: 1, b: 'x' }] }),
      now: 1_700_000_000_000,
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /coordonnées|ligne géolocalisée/i);
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

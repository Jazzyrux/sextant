import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  communeIndexStatus,
  loadCommuneIndex,
  pointsFromOfficialPlaces,
  resetCommuneIndexCache,
} from './communeIndex.js';

/**
 * The join promises three things, and each one costs a point when it fails:
 * a published commune code reaches the map at the official centre, a column
 * that is not a commune code (a postal code) places nothing, and an ambiguous
 * or unknown name stays unplaced instead of being drawn somewhere plausible.
 */

const OFFICIAL = {
  communes: [
    ['75056', 'Paris', 2.3522, 48.8566],
    ['69123', 'Lyon', 4.8357, 45.764],
    ['01001', "L'Abergement-Clémenciat", 4.9306, 46.1478],
    ['37018', 'Ballan-Miré', 0.5167, 47.3333],
    ['37181', 'Rouziers-de-Touraine', 0.45, 47.5],
    ['37201', 'Saint-Sauveur', 0.6, 47.2],
    ['37301', 'Saint-Sauveur', 0.8, 47.4],
  ],
  names: {
    paris: '75056',
    lyon: '69123',
    'abergement clemenciat': '01001',
    'ballan mire': '37018',
    'rouziers de touraine': '37181',
    // Two communes share the name: the index refuses it, and so does the join.
    'saint sauveur': null,
  },
  departments: {
    '75': ['Paris', 2.3522, 48.8566],
    '69': ['Rhône', 4.7, 45.7],
    '37': ['Indre-et-Loire', 0.7, 47.3],
  },
  regions: { '11': ['Île-de-France', 2.4, 48.8] },
};

function index() {
  return {
    communes: new Map(OFFICIAL.communes.map(([code, name, lon, lat]) => [code, { code, name, lon, lat }])),
    names: new Map(Object.entries(OFFICIAL.names)),
    departments: new Map(
      Object.entries(OFFICIAL.departments).map(([code, [name, lon, lat]]) => [code, { code, name, lon, lat }]),
    ),
    regions: new Map(),
  };
}

const META = { id: 'datagouv:x', country: 'FR', title: 'Résultats', source: 'datagouv-catalogue' };

test('un code commune publié devient un point au centre officiel', () => {
  const result = pointsFromOfficialPlaces(
    [
      { code_commune: '75056', electeurs: 100 },
      { code_commune: '69123', electeurs: 50 },
      { code_commune: '75056', electeurs: 20 },
    ],
    META,
    { index: index() },
  );
  assert.equal(result.points.length, 2);
  const paris = result.points.find((point) => point.name === 'Paris');
  assert.equal(paris.lat, 48.8566);
  assert.equal(paris.lon, 2.3522);
  // Two rows of the same commune are one point carrying two rows, not two points.
  assert.equal(paris.value, 2);
  assert.equal(paris.metric, 'records');
  assert.equal(paris.granularity, 'commune');
  assert.match(paris.positionBasis, /commune-code/);
  assert.equal(paris.dataset, 'Résultats');
});

test('un code postal n’est pas un code commune : rien n’est placé', () => {
  const result = pointsFromOfficialPlaces(
    [
      { code_postal: '75056', commune: '' },
      { code_postal: '69123', commune: '' },
    ],
    META,
    { index: index() },
  );
  assert.equal(result.points.length, 0);
  assert.match(result.reason, /Aucune colonne/);
});

test('un nom ambigu n’est pas résolu au plus peuplé', () => {
  const result = pointsFromOfficialPlaces(
    [
      { commune: 'Saint-Sauveur', valeur: 10 },
      { commune: 'Ballan-Miré', valeur: 3 },
      { commune: "L'Abergement-Clémenciat", valeur: 1 },
    ],
    META,
    { index: index() },
  );
  const names = result.points.map((point) => point.name).sort();
  assert.deepEqual(names, ['Ballan-Miré', "L'Abergement-Clémenciat"]);
  assert.equal(result.unplaced, 1);
});

test('un code inconnu reste non placé, jamais rapproché', () => {
  const result = pointsFromOfficialPlaces(
    [{ code_insee: '99999' }, { code_insee: '75056' }],
    META,
    { index: index() },
  );
  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].name, 'Paris');
  assert.equal(result.unplaced, 1);
});

test('à défaut de commune, le département place la ligne', () => {
  const result = pointsFromOfficialPlaces(
    [
      { code_departement: '37', montant: 12 },
      { code_departement: '69', montant: 8 },
    ],
    META,
    { index: index() },
  );
  assert.equal(result.points.length, 2);
  const rhone = result.points.find((point) => point.name === 'Rhône');
  assert.equal(rhone.lat, 45.7);
  assert.equal(rhone.granularity, 'departement');
  assert.match(rhone.positionBasis, /departement-code/);
});

test('une population publiée devient la métrique du point', () => {
  const result = pointsFromOfficialPlaces(
    [
      { code_commune: '75056', population: 2145906 },
      { code_commune: '69123', population: 522969 },
    ],
    META,
    { index: index() },
  );
  assert.equal(result.points[0].metric, 'population');
  assert.equal(result.points[0].value, 2145906);
  assert.equal(result.points[0].population, 2145906);
});

test('l’index officiel est téléchargé une fois puis relu du disque', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'commune-index-'));
  const previous = process.env.GEV_GEO_DIR;
  process.env.GEV_GEO_DIR = dir;
  resetCommuneIndexCache();
  try {
    assert.equal(communeIndexStatus().available, false);
    let calls = 0;
    const fetchImpl = async (url) => {
      calls += 1;
      if (String(url).includes('/communes?'))
        return new Response(
          JSON.stringify([
            { nom: 'Paris', code: '75056', centre: { coordinates: [2.3522, 48.8566] } },
            { nom: 'Lyon', code: '69123', centre: { coordinates: [4.8357, 45.764] } },
          ]),
          { status: 200 },
        );
      return new Response('[]', { status: 200 });
    };
    const first = await loadCommuneIndex({ fetchImpl });
    assert.equal(first.communes.size, 2);
    assert.equal(calls, 3);
    // The cache is on disk: a restart reads the file, not the network.
    resetCommuneIndexCache();
    const second = await loadCommuneIndex({ fetchImpl });
    assert.equal(second.communes.size, 2);
    assert.equal(calls, 3);
    assert.equal(communeIndexStatus().available, true);
    assert.equal(communeIndexStatus().communes, 2);
  } finally {
    resetCommuneIndexCache();
    if (previous === undefined) delete process.env.GEV_GEO_DIR;
    else process.env.GEV_GEO_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

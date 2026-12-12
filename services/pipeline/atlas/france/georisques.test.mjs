/**
 * Géorisques ne publie pas de coordonnée : le point vient du centre de commune.
 *
 * Le test vérifie trois choses : le point est le centre publié (pas une forme
 * inventée), une commune sans centre ou en erreur est écartée sans déplacer les
 * autres, et la couche déclare elle-même l'origine de son point.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { LAYER, communeRisks } from './georisques.mjs';

function response(body, status = 200) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name === 'content-length' ? String(text.length) : null) },
    async text() {
      return text;
    },
  };
}

const centres = {
  '75056': { nom: 'Paris', code: '75056', centre: { coordinates: [2.347, 48.859] } },
  '13055': { nom: 'Marseille', code: '13055', centre: { coordinates: [5.374, 43.296] } },
  '69123': { nom: 'Lyon', code: '69123', centre: { coordinates: [4.8357, 45.764] } },
};

const risksByCode = {
  '75056': {
    results: 1,
    page: 1,
    total_pages: 1,
    data: [
      {
        code_insee: '75056',
        libelle_commune: 'PARIS',
        risques_detail: [
          { libelle_risque_long: 'Inondation' },
          { libelle_risque_long: 'Mouvement de terrain' },
        ],
      },
    ],
  },
  '13055': {
    results: 1,
    page: 1,
    total_pages: 1,
    data: [
      {
        code_insee: '13055',
        libelle_commune: 'MARSEILLE',
        risques_detail: [{ libelle_risque_long: 'Feu de forêt' }],
      },
    ],
  },
  '69123': {
    results: 1,
    page: 1,
    total_pages: 1,
    data: [
      {
        code_insee: '69123',
        libelle_commune: 'LYON',
        risques_detail: [{ libelle_risque_long: 'Inondation' }],
      },
    ],
  },
};

function fetchFor({ missingCentre = [], brokenRisks = [] } = {}) {
  return async (url) => {
    const text = String(url);
    const code = /code_insee=(\d+)/.exec(text)?.[1] || /\/(\d{5})\?/.exec(text)?.[1];
    if (text.includes('geo.api.gouv.fr')) {
      if (missingCentre.includes(code) || !centres[code]) return response({}, 404);
      return response(centres[code]);
    }
    if (brokenRisks.includes(code)) return response({ error: 'indisponible' }, 500);
    return response(risksByCode[code]);
  };
}

test('chaque commune devient un point au centre publié, avec ses risques', async () => {
  const collection = await LAYER.read({ fetchImpl: fetchFor() });
  assert.equal(collection.type, 'FeatureCollection');
  const paris = collection.features.find((f) => f.properties.code_insee === '75056');
  assert.ok(paris);
  assert.deepEqual(paris.geometry.coordinates, [2.347, 48.859]);
  assert.equal(paris.properties.risques, 'Inondation · Mouvement de terrain');
  assert.equal(paris.properties.risque_principal, 'Inondation');
  assert.equal(paris.properties.nombre_risques, 2);
  assert.equal(paris.properties.libelle_commune, 'PARIS');
});

test('une commune sans centre ou en erreur est écartée, les autres restent', async () => {
  const collection = await LAYER.read({
    fetchImpl: fetchFor({ missingCentre: ['75056'], brokenRisks: ['13055'] }),
  });
  const codes = collection.features.map((f) => f.properties.code_insee);
  assert.deepEqual(codes, ['69123']);
  await assert.rejects(
    () => LAYER.read({ fetchImpl: async () => response({}, 404) }),
    /aucune commune posée/,
  );
});

test('la couche dit elle-même que son point est un centre de commune', () => {
  assert.equal(LAYER.positionBasis, 'commune-centre');
  assert.match(LAYER.positionSource, /geo\.api\.gouv\.fr/);
  assert.ok(LAYER.note.includes('aucune coordonnée'));
  assert.equal(LAYER.id, 'fr-georisques-risks');
  assert.equal(LAYER.country, 'FR');
});

test('les risques sont lus page par page et dédoublonnés', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    const page = Number(/page=(\d+)/.exec(String(url))?.[1] || 1);
    if (page === 1)
      return response({
        total_pages: 2,
        data: [{ libelle_commune: 'PARIS', risques_detail: [{ libelle_risque_long: 'Inondation' }] }],
      });
    return response({
      total_pages: 2,
      data: [
        {
          libelle_commune: 'PARIS',
          risques_detail: [
            { libelle_risque_long: 'Inondation' },
            { libelle_risque_long: 'Séisme' },
          ],
        },
      ],
    });
  };
  const result = await communeRisks('75056', { fetchImpl });
  assert.deepEqual(result.labels, ['Inondation', 'Séisme']);
  assert.equal(result.nom, 'PARIS');
  assert.equal(seen.length, 2);
});

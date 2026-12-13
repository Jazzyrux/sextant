/**
 * Le cadastre lit un WFS, pas un fichier GeoJSON.
 *
 * Le test fixe les deux réponses réelles (centre de commune, GeoJSON du WFS) et
 * vérifie que la couche rend les parcelles telles que le WFS les publie, sans
 * déplacer ni compléter une propriété. Aucun appel réseau.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { LAYER, wfsUrl } from './cadastre.mjs';

function response(body, status = 200) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name === 'content-length' ? String(text.length) : null) },
    async text() {
      return text;
    },
    async arrayBuffer() {
      return new TextEncoder().encode(text).buffer;
    },
  };
}

const commune = {
  nom: 'Montpellier',
  code: '34172',
  centre: { type: 'Point', coordinates: [3.876716, 43.610769] },
};

const parcelles = {
  type: 'FeatureCollection',
  numberMatched: 2,
  numberReturned: 2,
  features: [
    {
      type: 'Feature',
      id: 'parcelle.1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [3.87, 43.6],
            [3.871, 43.6],
            [3.871, 43.601],
            [3.87, 43.601],
            [3.87, 43.6],
          ],
        ],
      },
      properties: {
        gid: 1,
        idu: '34172000AB0001',
        code_insee: '34172',
        section: 'AB',
        numero: '0001',
        contenance: 240,
        nom_com: 'Montpellier',
      },
    },
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [3.872, 43.6],
            [3.873, 43.6],
            [3.873, 43.601],
            [3.872, 43.601],
            [3.872, 43.6],
          ],
        ],
      },
      properties: { gid: 2, code_insee: '34172', section: 'AB', numero: '0002' },
    },
  ],
};

test('la lecture rend les parcelles du WFS et garde leurs propriétés', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes('geo.api.gouv.fr')) return response(commune);
    return response(parcelles);
  };
  const collection = await LAYER.read({ fetchImpl });
  assert.equal(collection.type, 'FeatureCollection');
  assert.equal(collection.features.length, 2);
  assert.equal(collection.features[0].properties.numero, '0001');
  assert.equal(collection.features[0].properties.contenance, 240);
  assert.equal(collection.features[0].properties.source, 'PCI');
  // La seconde parcelle n'a ni contenance ni nom : rien n'est inventé.
  assert.equal('contenance' in collection.features[1].properties, false);
  assert.equal(collection.features[1].properties.commune, undefined);
  assert.equal(collection.features[0].geometry.type, 'Polygon');
});

test('la fenêtre WFS est en lat,lon et dérive du centre publié', async () => {
  let wfs = null;
  const fetchImpl = async (url) => {
    if (String(url).includes('geo.api.gouv.fr')) return response(commune);
    wfs = new URL(String(url));
    return response(parcelles);
  };
  await LAYER.read({ fetchImpl });
  assert.ok(wfs);
  assert.equal(wfs.searchParams.get('TYPENAME'), 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle');
  assert.equal(wfs.searchParams.get('outputFormat'), 'application/json');
  const [minLat, minLon] = wfs.searchParams.get('BBOX').split(',').map(Number);
  assert.ok(Math.abs(minLat - (43.610769 - 0.02)) < 1e-6, `lat en tête : ${minLat}`);
  assert.ok(Math.abs(minLon - (3.876716 - 0.02)) < 1e-6, `lon en second : ${minLon}`);
  // L'URL directe porte le même contrat.
  const direct = new URL(wfsUrl({ lat: 43.6, lon: 3.87, count: 10 }));
  assert.equal(direct.searchParams.get('COUNT'), '10');
});

test('un WFS en erreur lève une erreur nommée au lieu de rendre zéro parcelle', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('geo.api.gouv.fr')) return response(commune);
    return response({ error: 'service indisponible' }, 503);
  };
  await assert.rejects(() => LAYER.read({ fetchImpl }), /HTTP 503/);
});

test('la couche déclare sa licence et sa fenêtre, sans plafond de dessin', () => {
  assert.equal(LAYER.id, 'fr-cadastre-parcels');
  assert.equal(LAYER.country, 'FR');
  assert.equal(LAYER.licence, 'Licence Ouverte 2.0');
  assert.equal('maxPoints' in LAYER, false);
  assert.ok(LAYER.note.includes('centroïde'));
  assert.ok(LAYER.note.includes('dernière parcelle'));
});

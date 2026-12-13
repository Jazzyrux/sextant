/**
 * Garde-fou des couches linéaires.
 *
 * Il échoue si une couche déclarée linéaire ne rend qu'un seul sommet, ou si sa
 * géométrie ne couvre pas plusieurs degrés. Il vérifie aussi les deux cas de
 * preuve : Suez et Panama en lignes de plusieurs sommets, et un lac connu par
 * son contour.
 *
 * Les relevés sont dans le dépôt, comme les autres couches : le test lit le
 * fichier publié, pas une réponse réseau.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));

/** Les couches linéaires que le build publie et que le globe dessine. */
const LINE_LAYERS = Object.freeze([
  { id: 'rivers', minObjects: 1000, minSpanDegrees: 100 },
  { id: 'canals', minObjects: 1000, minSpanDegrees: 30 },
  { id: 'france-rail', minObjects: 100000, minSpanDegrees: 5 },
  { id: 'trajets', minObjects: 1000, minSpanDegrees: 30 },
]);

/** Les couches de contour : un lac se dessine par son anneau fermé. */
const POLYGON_LAYERS = Object.freeze([
  { id: 'lakes', minObjects: 1000, minSpanDegrees: 100 },
]);

/**
 * Le relevé d'une couche : un seul fichier, ou l'index et tous ses morceaux.
 *
 * Un relevé au-delà de 25 Mo ne passe pas la limite du déploiement : il est
 * publié découpé par paquets d'objets, et l'index porte le compte exact.
 */
function readLayer(id) {
  const single = resolve(root, 'public/data/layers', `${id}.json`);
  if (existsSync(single)) return JSON.parse(readFileSync(single, 'utf8'));
  const dir = resolve(root, 'public/data/layers');
  const index = JSON.parse(readFileSync(resolve(dir, `${id}.parts.json`), 'utf8'));
  const features = [];
  for (const part of index.parts) {
    const body = JSON.parse(readFileSync(resolve(dir, part.file), 'utf8'));
    features.push(...body.features);
  }
  return { ...(index.header || {}), ok: true, id, count: index.count, features };
}

function span(bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4) return { lat: 0, lon: 0 };
  return {
    lat: Math.abs(bounds[3] - bounds[1]),
    lon: Math.abs(bounds[2] - bounds[0]),
  };
}

function verticesOf(feature) {
  return (feature?.parts || []).reduce((sum, part) => sum + (part?.length || 0), 0);
}

for (const layer of LINE_LAYERS) {
  test(`${layer.id} : chaque objet linéaire porte au moins deux sommets`, () => {
    const payload = readLayer(layer.id);
    assert.equal(payload.ok, true, `${layer.id} : relevé non lisible`);
    assert.equal(payload.geometry, 'line', `${layer.id} : déclaré non linéaire`);
    assert.ok(Array.isArray(payload.features), `${layer.id} : aucun objet`);
    assert.equal(payload.count, payload.features.length, `${layer.id} : compte faux`);
    assert.ok(
      payload.features.length >= layer.minObjects,
      `${layer.id} : ${payload.features.length} objets, ${layer.minObjects} attendus`,
    );

    const singleVertex = payload.features.filter(
      (feature) => verticesOf(feature) < 2 || (feature.parts || []).length === 0,
    );
    assert.deepEqual(
      singleVertex.map((feature) => feature.id || feature.title),
      [],
      `${layer.id} : ${singleVertex.length} objet(s) rendu(s) en un seul sommet`,
    );

    for (const feature of payload.features) {
      for (const part of feature.parts) {
        assert.ok(
          part.length >= 2,
          `${layer.id} / ${feature.title} : tronçon de ${part.length} sommet(s)`,
        );
      }
      assert.equal(feature.vertices, verticesOf(feature), `${layer.id} : sommets faux`);
    }

    const bounds = payload.bounds;
    const extent = span(bounds);
    assert.ok(
      Math.max(extent.lat, extent.lon) >= layer.minSpanDegrees,
      `${layer.id} : étendue ${extent.lat.toFixed(2)}° lat / ${extent.lon.toFixed(2)}° lon, ${layer.minSpanDegrees}° attendus`,
    );
  });
}

for (const layer of POLYGON_LAYERS) {
  test(`${layer.id} : chaque lac se dessine par un contour fermé`, () => {
    const payload = readLayer(layer.id);
    assert.equal(payload.ok, true);
    assert.equal(payload.geometry, 'polygon', `${layer.id} : déclaré non surfacique`);
    assert.ok(payload.features.length >= layer.minObjects);
    for (const feature of payload.features) {
      assert.ok(feature.parts.length >= 1, `${layer.id} / ${feature.title} : sans contour`);
      for (const ring of feature.parts) {
        assert.ok(ring.length >= 4, `${layer.id} / ${feature.title} : anneau trop court`);
        const first = ring[0];
        const last = ring[ring.length - 1];
        assert.deepEqual(
          [first[0], first[1]],
          [last[0], last[1]],
          `${layer.id} / ${feature.title} : anneau non fermé`,
        );
      }
    }
    const extent = span(payload.bounds);
    assert.ok(
      Math.max(extent.lat, extent.lon) >= layer.minSpanDegrees,
      `${layer.id} : étendue insuffisante`,
    );
  });
}

test('Suez : une ligne de plus d’un degré de latitude', () => {
  const payload = readLayer('canals');
  const suez = payload.features.filter((feature) =>
    /suez|السويس/i.test(`${feature.title} ${feature.id}`),
  );
  assert.ok(suez.length > 0, 'canaux : Suez absent du relevé');
  const canal = suez.sort((a, b) => b.vertices - a.vertices)[0];
  const extent = span(canal.bounds);
  assert.ok(canal.vertices >= 100, `Suez : ${canal.vertices} sommets`);
  assert.ok(canal.parts.length >= 2, `Suez : ${canal.parts.length} tronçon`);
  assert.ok(
    extent.lat >= 1,
    `Suez : ${extent.lat.toFixed(3)}° de latitude, 1° attendu`,
  );
  assert.ok(canal.lengthKm > 150, `Suez : ${canal.lengthKm} km`);
});

test('Panama : une ligne de plusieurs centaines de sommets, pas un point', () => {
  const payload = readLayer('canals');
  const panama = payload.features.filter((feature) =>
    /panam/i.test(`${feature.title} ${feature.id}`),
  );
  assert.ok(panama.length > 0, 'canaux : Panama absent du relevé');
  const canal = panama.sort((a, b) => b.vertices - a.vertices)[0];
  assert.ok(canal.vertices >= 300, `Panama : ${canal.vertices} sommets`);
  assert.ok(canal.parts.length >= 10, `Panama : ${canal.parts.length} tronçons`);
  assert.ok(canal.lengthKm > 70, `Panama : ${canal.lengthKm} km`);
});

test('Léman et lac Eyre : un contour, pas un point', () => {
  const payload = readLayer('lakes');
  for (const pattern of [/geneva/i, /eyre/i]) {
    const lake = payload.features.find((feature) => pattern.test(feature.title || ''));
    assert.ok(lake, `lacs : ${pattern} absent du relevé`);
    assert.equal(lake.geometry, 'polygon');
    assert.ok(lake.vertices >= 30, `${lake.title} : ${lake.vertices} sommets`);
  }
});

test('Trajets : chaque tracé est déclaré dérivé des deux extrémités', () => {
  const payload = readLayer('trajets');
  assert.ok(payload.features.length >= 1000);
  const wrong = payload.features.filter(
    (feature) => feature.derived !== true || !Array.isArray(feature.derivedFrom),
  );
  assert.deepEqual(
    wrong.slice(0, 5).map((feature) => feature.id),
    [],
    'trajets : un tracé n’est pas déclaré dérivé',
  );
});

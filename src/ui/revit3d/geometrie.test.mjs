import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SANS_GEOMETRIE,
  UNITES_INCONNUES,
  baseCamera,
  enveloppe,
  facteurVersMetres,
  primitivesDepuisGeometrie,
  projectionOrthographique,
} from './geometrie.js';

/** A one-metre cube at the origin, in the shape `get_geometry` publishes. */
const cube = (elementId = 1, level = 'Level 1') => ({
  elementId,
  category: 'Walls',
  level,
  min: [0, 0, 0],
  max: [1000, 1000, 1000],
});

test('a known project unit converts; an unknown one does not', () => {
  assert.equal(facteurVersMetres('millimetres'), 0.001);
  assert.equal(facteurVersMetres(' Metres '), 1);
  assert.equal(facteurVersMetres(''), null);
  assert.equal(facteurVersMetres('feet'), null);
  assert.equal(facteurVersMetres(undefined), null);
});

test('a bridge with no geometry yields no primitive, and says so', () => {
  for (const payload of [null, {}, { elements: [] }, { units: 'millimetres' }]) {
    const result = primitivesDepuisGeometrie(payload);
    assert.equal(result.primitives.length, 0);
    assert.equal(result.motif, SANS_GEOMETRIE);
  }
});

test('an element without a published extent is ignored, never drawn', () => {
  const result = primitivesDepuisGeometrie({
    units: 'millimetres',
    elements: [
      { elementId: 1001, category: 'Walls', level: 'Level 1' },
      { elementId: 1002, category: 'Walls', level: 'Level 1', min: [0, 0, 0] },
      { elementId: 1003, category: 'Walls', level: 'Level 1', min: [0, 0, 0], max: [0, 10, 10] },
      cube(1004),
    ],
  });
  assert.equal(result.primitives.length, 1);
  assert.equal(result.ignorees, 3);
  assert.equal(result.primitives[0].elementId, 1004);
});

test('units this module cannot scale keep the geometry out instead of guessing', () => {
  const result = primitivesDepuisGeometrie({
    units: 'feet',
    elements: [cube(1)],
    levels: [{ name: 'Level 1', elevation: 0 }],
  });
  assert.equal(result.primitives.length, 0);
  assert.equal(result.motif, UNITES_INCONNUES);
  assert.equal(result.ignorees, 1);
  assert.equal(result.niveaux.length, 0);
  assert.equal(projectionOrthographique(result.primitives).polygones.length, 0);
});

test('extents become metre-sized centred primitives, levels keep their elevation', () => {
  const result = primitivesDepuisGeometrie({
    units: 'millimetres',
    levels: [
      { name: 'Level 1', elevation: 0 },
      { name: 'Level 2', elevation: 3200 },
    ],
    elements: [cube(1001), cube(1002, 'Level 2')],
  });
  assert.equal(result.motif, null);
  assert.deepEqual(result.primitives[0].centre, [0.5, 0.5, 0.5]);
  assert.deepEqual(result.primitives[0].taille, [1, 1, 1]);
  assert.equal(result.primitives[1].niveau, 'Level 2');
  assert.deepEqual(
    result.niveaux.map((level) => level.elevation),
    [0, 3.2],
  );
});

test('the envelope wraps every primitive', () => {
  const { primitives } = primitivesDepuisGeometrie({
    units: 'metres',
    elements: [
      { elementId: 1, category: 'Walls', min: [0, 0, 0], max: [2, 2, 2] },
      { elementId: 2, category: 'Walls', min: [4, 0, 0], max: [6, 2, 1] },
    ],
  });
  const boite = enveloppe(primitives);
  assert.deepEqual(boite.bas, [0, 0, 0]);
  assert.deepEqual(boite.haut, [6, 2, 2]);
  assert.deepEqual(boite.centre, [3, 1, 1]);
  assert.equal(enveloppe([]), null);
});

test('the camera basis is orthonormal', () => {
  const { avant, droite, haut } = baseCamera(35, 28);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const vector of [avant, droite, haut])
    assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-9);
  assert.ok(Math.abs(dot(avant, droite)) < 1e-9);
  assert.ok(Math.abs(dot(avant, haut)) < 1e-9);
  assert.ok(Math.abs(dot(droite, haut)) < 1e-9);
});

test('a cube projects three visible faces, painter-sorted, inside the viewport', () => {
  const { primitives } = primitivesDepuisGeometrie({ units: 'metres', elements: [cube(7)] });
  const { polygones, largeur, hauteur } = projectionOrthographique(primitives, {
    azimut: 35,
    elevation: 28,
    largeur: 400,
    hauteur: 300,
  });
  assert.equal(polygones.length, 3);
  for (const polygon of polygones) {
    assert.equal(polygon.points.length, 4);
    assert.equal(polygon.elementId, 7);
    assert.ok(polygon.eclat >= 0.42 && polygon.eclat <= 1);
    for (const [x, y] of polygon.points) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      assert.ok(x >= 0 && x <= largeur, `x ${x} hors cadre`);
      assert.ok(y >= 0 && y <= hauteur, `y ${y} hors cadre`);
    }
  }
  const depths = polygones.map((polygon) => polygon.profondeur);
  assert.deepEqual(depths, [...depths].sort((a, b) => b - a));
});

test('two boxes give six polygons; a different camera gives different pixels', () => {
  const { primitives } = primitivesDepuisGeometrie({
    units: 'metres',
    elements: [
      { elementId: 1, category: 'Walls', min: [0, 0, 0], max: [2, 2, 3] },
      { elementId: 2, category: 'Rooms', min: [2, 0, 0], max: [4, 2, 2] },
    ],
  });
  const face = projectionOrthographique(primitives, { azimut: 35, elevation: 28 });
  assert.equal(face.polygones.length, 6);
  const profil = projectionOrthographique(primitives, { azimut: 90, elevation: 5 });
  assert.notDeepEqual(profil.polygones[0].points, face.polygones[0].points);
});

test('an empty model projects nothing at all', () => {
  const { polygones, echelle } = projectionOrthographique([]);
  assert.equal(polygones.length, 0);
  assert.equal(echelle, 0);
});

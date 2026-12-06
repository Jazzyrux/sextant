import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRIMITIVES_TEST } from './primitives.mjs';
import { rendrePng } from './rasteriser.mjs';

test('le PNG est valide, aux bonnes dimensions, et non uniforme', () => {
  const { png, largeur, hauteur, polygones } = rendrePng(PRIMITIVES_TEST, { largeur: 640, hauteur: 420 });
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), largeur);
  assert.equal(png.readUInt32BE(20), hauteur);
  assert.equal(largeur, 640);
  assert.equal(hauteur, 420);
  assert.equal(polygones, PRIMITIVES_TEST.length * 3);
  const couleurs = new Set();
  for (let i = 40; i < png.length - 20; i += 97) couleurs.add(png[i]);
  assert.ok(couleurs.size > 3, 'le rendu doit peindre autre chose que le fond');
  assert.ok(png.length > 1024);
});

test('deux rendus du même modèle sont identiques octet pour octet', () => {
  const a = rendrePng(PRIMITIVES_TEST, { largeur: 320, hauteur: 240 });
  const b = rendrePng(PRIMITIVES_TEST, { largeur: 320, hauteur: 240 });
  assert.ok(a.png.equals(b.png));
});

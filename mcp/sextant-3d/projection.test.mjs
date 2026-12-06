import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRIMITIVES_TEST, normaliserPrimitives } from './primitives.mjs';
import { rendreIsometrique } from './projection.mjs';

test('une boîte rend trois faces visibles', () => {
  const rendu = rendreIsometrique([{ id: 'b', categorie: 'Murs', niveau: 'N0', min: [0, 0, 0], max: [1, 1, 1] }]);
  assert.equal(rendu.polygones, 3);
  assert.equal(rendu.boites, 1);
  assert.match(rendu.svg, /<polygon /);
});

test('le rendu est déterministe et pèse plus d’un kilooctet', () => {
  const a = rendreIsometrique(PRIMITIVES_TEST, { largeur: 1280, hauteur: 900 });
  const b = rendreIsometrique(PRIMITIVES_TEST, { largeur: 1280, hauteur: 900 });
  assert.equal(a.svg, b.svg);
  assert.equal(a.polygones, PRIMITIVES_TEST.length * 3);
  assert.ok(Buffer.byteLength(a.svg, 'utf8') > 1024, 'le SVG doit dépasser 1 Ko');
  assert.deepEqual(a.niveaux, ['Niveau 0', 'Niveau 1']);
  assert.match(a.svg, /data-sources="fixture"/);
});

test('aucune primitive : un SVG vide mais valide, sans volume inventé', () => {
  const rendu = rendreIsometrique([], { sources: ['pont:http://127.0.0.1:1/mcp'] });
  assert.equal(rendu.polygones, 0);
  assert.match(rendu.svg, /^<\?xml/);
  assert.match(rendu.svg, /0 volume\(s\)/);
});

test('normaliserPrimitives lit les boîtes et compte les lignes sans position', () => {
  const { primitives, lignes, sansPosition } = normaliserPrimitives({
    structuredContent: {
      elements: [
        { elementId: 1, category: 'Walls', level: 'Level 1', min: [0, 0, 0], max: [2, 0.2, 3] },
        { elementId: 2, category: 'Doors', level: 'Level 1' },
        { elementId: 3, category: 'Rooms', min: { x: 1, y: 2, z: 3 }, max: { x: 4, y: 5, z: 6 } },
      ],
    },
  });
  assert.equal(lignes, 3);
  assert.equal(sansPosition, 1);
  assert.equal(primitives.length, 2);
  assert.deepEqual(primitives[1].max, [4, 5, 6]);
  assert.equal(primitives[1].categorie, 'Rooms');
});

test('normaliserPrimitives refuse d’inventer une boîte à partir d’un id seul', () => {
  const { primitives, sansPosition } = normaliserPrimitives({ elements: [{ elementId: 1001, category: 'Walls' }] });
  assert.equal(primitives.length, 0);
  assert.equal(sansPosition, 1);
});

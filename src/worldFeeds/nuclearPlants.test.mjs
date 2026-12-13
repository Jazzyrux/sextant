/* Le relevé publié de `nuclear-plants` : chaque centrale de Wikidata, aucun
 * objet perdu.
 *
 * La couche lisait `public/data/layers/nuclear-plants.json`, absent : la carte
 * ouvrait donc une couche vide, sans dire pourquoi. Le fichier est maintenant
 * écrit par `scripts/fetch-wikidata-places.mjs` (classe Q134447, point `P625`).
 * Ce test lit le vrai fichier : le compte publié est celui des points écrits,
 * et chaque point porte un lieu et un nom.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const snapshot = JSON.parse(
  await readFile(
    new URL('../../public/data/layers/nuclear-plants.json', import.meta.url),
    'utf8',
  ),
);

test('nuclear-plants : le compte publié est le nombre de points', () => {
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.id, 'nuclear-plants');
  assert.ok(snapshot.points.length > 100, `${snapshot.points.length} points`);
  assert.equal(snapshot.count, snapshot.points.length);
});

test('nuclear-plants : chaque point a une position et un nom', () => {
  const broken = snapshot.points.filter(
    (point) =>
      !Number.isFinite(Number(point.lon)) ||
      !Number.isFinite(Number(point.lat)) ||
      !String(point.title || '').trim(),
  );
  assert.deepEqual(broken.slice(0, 3), []);
});

test('nuclear-plants : la source est nommée', () => {
  assert.equal(snapshot.provider, 'Wikidata');
  assert.match(snapshot.attribution, /Wikidata/);
  assert.match(snapshot.license, /CC0/);
});

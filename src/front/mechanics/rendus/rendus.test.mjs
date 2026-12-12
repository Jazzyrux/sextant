import test from 'node:test';
import assert from 'node:assert/strict';
import { lireGrille, tailleGrille, valeurEn, vitesse } from './grille.mjs';
import {
  bandes,
  cellules,
  donneeDe,
  isolignes,
  points,
  primitives,
  rendusDisponibles,
  vecteurs,
} from './rendus.mjs';

/** Une grille 4 × 3 jouet : u = 3 partout, v = 4 partout, nuages en dégradé. */
function jouet() {
  const nx = 4;
  const ny = 3;
  const points = nx * ny;
  const n = points * 3;
  const buffer = new ArrayBuffer(n * 4);
  const values = new Float32Array(buffer);
  for (let i = 0; i < points; i += 1) {
    values[i] = 3;
    values[points + i] = 4;
    values[points * 2 + i] = i * 10;
  }
  return { buffer, manifest: { grid: { nx, ny }, scalar: { kind: 'clouds' } } };
}

test('la grille se décode en u, v et champ, sans rien inventer', () => {
  const { buffer, manifest } = jouet();
  assert.deepEqual(tailleGrille(manifest), { nx: 4, ny: 3, points: 12 });
  const grille = lireGrille(buffer, manifest);
  assert.equal(grille.u[0], 3);
  assert.equal(grille.v[0], 4);
  assert.equal(grille.champ[3], 30);
  assert.equal(vitesse(3, 4), 5);
  assert.equal(valeurEn(grille, 'vent', 0), 5);
  assert.equal(valeurEn(grille, 'nuages', 3), 30);
});

test('une taille de binaire fausse est refusée, pas complétée', () => {
  const { manifest } = jouet();
  assert.throws(() => lireGrille(new ArrayBuffer(8), manifest), /octets/);
  assert.throws(() => tailleGrille({ grid: null }), /dimensions/);
});

test('le vent n’a pas de rendu nuages, les nuages n’ont pas de vecteurs', () => {
  const vent = rendusDisponibles('vent').map((r) => r.id);
  const nuages = rendusDisponibles('nuages').map((r) => r.id);
  assert.deepEqual(vent, ['points', 'densite', 'vecteurs', 'isolignes', 'aires']);
  assert.deepEqual(nuages, ['points', 'densite', 'isolignes', 'aires', 'nuages']);
  assert.equal(donneeDe('nuages').unite, '%');
  assert.equal(donneeDe('inconnu'), null);
});

test('chaque rendu rend des primitives, et la donnée ne change pas', () => {
  const { buffer, manifest } = jouet();
  const grille = lireGrille(buffer, manifest);
  assert.equal(points(grille, 'vent', { pas: 1 }).length, 12);
  assert.equal(points(grille, 'vent', { pas: 1 })[0].v, 5);
  assert.equal(cellules(grille, 'nuages', { pas: 1 })[3].v, 30);
  assert.equal(vecteurs(grille, { pas: 1 }).length, 12);
  assert.equal(bandes(grille, 'nuages', { pas: 1 }).cellules.length, 12);
  assert.equal(bandes(grille, 'nuages').cellules.length, 4);
  assert.ok(isolignes(grille, 'nuages', { pas: 1 }).segments.length > 0);
  assert.equal(primitives(grille, 'vent', 'vecteurs').type, 'vecteurs');
  assert.equal(primitives(grille, 'nuages', 'nuages').type, 'cellules');
  assert.equal(primitives(grille, 'vent', 'inconnu'), null);
});

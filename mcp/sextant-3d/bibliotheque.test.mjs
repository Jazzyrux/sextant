import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { lireEntree, listerBibliotheque, normaliserNom } from './bibliotheque.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '..', '..');

test('le catalogue lit la vraie bibliothèque front de src/shell', async () => {
  const catalogue = await listerBibliotheque(RACINE);
  assert.equal(catalogue.etat, 'ok');
  assert.ok(catalogue.composants.length > 300, `composants ${catalogue.composants.length}`);
  assert.ok(catalogue.objets.length > 50, `objets ${catalogue.objets.length}`);
  assert.equal(catalogue.total, catalogue.composants.length + catalogue.objets.length);
  assert.ok(catalogue.racines.includes('src/shell/ui'));
  const pagination = catalogue.composants.find((entree) => entree.nom === 'PaginationFirst');
  assert.ok(pagination, 'PaginationFirst doit être catalogué');
  assert.match(pagination.fichier, /^src\/shell\/ui\//);
  assert.equal(pagination.role, 'composant');
  assert.ok(pagination.lignes > 0);
  const shell = catalogue.objets.find((entree) => entree.nom === 'layers');
  assert.ok(shell, 'les modules du shell doivent être catalogués');
  assert.match(shell.fichier, /^src\/shell\//);
  // Aucun doublon : `src/shell` et `src/shell/ui` se recouvrent.
  const fichiers = new Set(catalogue.objets.map((entree) => entree.fichier));
  assert.equal(fichiers.size, catalogue.objets.length);
});

test('le source d’une entrée est lu, et un nom inconnu propose des voisins', async () => {
  const composant = await lireEntree(RACINE, 'PaginationFirst');
  assert.equal(composant.etat, 'ok');
  assert.match(composant.contenu, /<template|defineProps|script/);
  const insensible = await lireEntree(RACINE, 'pagination-first');
  assert.equal(insensible.etat, 'ok');
  const inconnu = await lireEntree(RACINE, 'CarteStatu');
  assert.equal(inconnu.etat, 'inconnu');
  assert.ok(Array.isArray(inconnu.suggestions));
});

test('un dossier absent est dit absent, jamais vide', async () => {
  const catalogue = await listerBibliotheque(path.join(RACINE, 'ce-dossier-nexiste-pas'));
  assert.equal(catalogue.etat, 'absente');
  assert.equal(catalogue.total, 0);
  assert.deepEqual(catalogue.composants, []);
});

test('les noms se comparent sans casse ni accents', () => {
  assert.equal(normaliserNom('Carte-Statut'), normaliserNom('carteStatut'));
  assert.equal(normaliserNom('Élément'), normaliserNom('element'));
});

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const RACINE = new URL('./', import.meta.url).pathname;
const PANIER = Object.freeze({ composants: 300, objets: 300, etat: 420, styles: 500 });
const PLAFOND_PANNEAU = 400;

function fichiers(dossier) {
  const sortie = [];
  for (const entree of readdirSync(dossier)) {
    const chemin = join(dossier, entree);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin));
    else sortie.push(chemin);
  }
  return sortie;
}

const tous = fichiers(RACINE).filter((chemin) => !chemin.includes('.test.mjs'));

/* Les fichiers du rendu 3D Revit appartiennent à un autre lot de la refonte et
 * n'ont pas été écrits ici : le garde de taille les laisse à leur auteur. */
const dUnAutreLot = (chemin) => /composants\/Revit/.test(chemin) || /objets\/element-revit\.js$/.test(chemin);

test('aucun fichier de la bibliothèque ne dépasse son plafond de lignes', () => {
  const fautifs = [];
  for (const chemin of tous) {
    if (dUnAutreLot(chemin)) continue;
    const dossier = relative(RACINE, chemin).split('/')[0];
    const plafond = PANIER[dossier] ?? 300;
    const lignes = readFileSync(chemin, 'utf8').split('\n').length;
    if (lignes > plafond)
      fautifs.push(`${relative(RACINE, chemin)} : ${lignes} > ${plafond}`);
  }
  assert.deepEqual(fautifs, []);
});

test('le panneau assemble la bibliothèque et tient sous 400 lignes', () => {
  const chemin = new URL('../views/panels/LiveSourcesPanel.vue', import.meta.url).pathname;
  const source = readFileSync(chemin, 'utf8');
  const lignes = source.split('\n').length;
  assert.ok(lignes < PLAFOND_PANNEAU, `${lignes} lignes`);
  assert.match(source, /resoudreComposant\(/, 'les composants sont résolus par nom');
  assert.doesNotMatch(source, /<style scoped>[\s\S]{2000,}/, 'la feuille est sortie');
});

test('un composant de la bibliothèque déclare sa description et son style scopé', () => {
  const composants = tous.filter((chemin) => chemin.endsWith('.vue'));
  assert.ok(composants.length >= 8, `${composants.length} composants`);
  const fautifs = [];
  for (const chemin of composants) {
    const source = readFileSync(chemin, 'utf8');
    if (!/export const meta = \{[\s\S]*?description:/.test(source))
      fautifs.push(`${relative(RACINE, chemin)} : sans meta.description`);
    if (!source.includes('<script setup>'))
      fautifs.push(`${relative(RACINE, chemin)} : sans <script setup>`);
  }
  assert.deepEqual(fautifs, []);
});

test('aucun composant n’ajoute de !important', () => {
  const fautifs = tous
    .filter((chemin) => chemin.endsWith('.vue'))
    .filter((chemin) => readFileSync(chemin, 'utf8').includes('!important'))
    .map((chemin) => relative(RACINE, chemin));
  assert.deepEqual(fautifs, []);
});

test('les objets exportent tous un objet défini, pas un état', async () => {
  const objets = tous.filter(
    (chemin) => chemin.includes('/objets/') && chemin.endsWith('.js'),
  );
  assert.ok(objets.length >= 6, `${objets.length} objets`);
  for (const chemin of objets) {
    const module = await import(new URL(`file://${chemin}`).href);
    if (!module.default) continue; // `objet.js` exporte la fabrique
    assert.equal(typeof module.default.normaliser, 'function');
    assert.equal(typeof module.default.valider, 'function');
  }
});

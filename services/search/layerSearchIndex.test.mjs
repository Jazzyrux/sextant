/* L'index de recherche se construit comme le build le construit, et ne ment pas.
 *
 * Le test relit les couches et les fiches du dépôt par le script du build, deux
 * fois, et compare : même dépôt, même octet. Quand un index publié existe dans
 * `dist/`, il est comparé à la reconstruction. Les fiches qualifiées doivent
 * toutes y être, et une couche sans données doit y rester, marquée.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildSearchIndex,
  indexLayer,
  searchIndexText,
} from './layerSearchIndex.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const locales = [
  { code: 'fr', catalogue: { 'World ports': 'Ports mondiaux' } },
  { code: 'de', catalogue: {} },
];

function rebuild(name) {
  const dir = mkdtempSync(join(tmpdir(), 'layers-search-'));
  const out = join(dir, `${name}.json`);
  execFileSync(
    process.execPath,
    ['scripts/build-layer-search-index.mjs', '--out', out],
    { cwd: root, stdio: 'pipe' },
  );
  return readFileSync(out, 'utf8');
}

test('une couche sans données entre dans l’index et le dit', () => {
  const row = indexLayer({ id: 'sans-donnees', label: 'Sans données' }, null, locales);
  assert.equal(row.donnees.disponible, false);
  assert.equal(row.donnees.points, null);
  assert.equal(row.formes.length, 0);
});

test('une couche avec fiche porte ses rendus, sa licence et sa fraîcheur', () => {
  const fiche = {
    mesure: 'Centrales nucléaires et réacteurs.',
    forme: 'point',
    couverture: 'Le monde entier.',
    periode: 'Non publiée.',
    cadence: 'Non déclarée.',
    licence: 'CC BY 4.0 (WRI).',
    fraicheur: { type: 'lu-le', valeur: '2026-12-12T00:00:00Z' },
    rendus: [{ mode: 'points', ajoute: 'La position.', trahit: 'Rien de la capacité.' }],
    statut: 'qualifie',
  };
  const row = indexLayer(
    { id: 'nuclear', label: 'Nuclear', points: 432, readAt: null },
    fiche,
    locales,
  );
  assert.equal(row.donnees.disponible, true);
  assert.equal(row.donnees.points, 432);
  assert.deepEqual(row.formes, ['point']);
  assert.equal(row.rendus[0].mode, 'points');
  assert.equal(row.licence, 'CC BY 4.0 (WRI).');
  assert.equal(row.fraicheur.type, 'lu-le');
  assert.equal(row.qualification, 'qualifie');
  assert.ok(row.variables.includes('nucléaires'), 'les variables viennent de la mesure');
});

test('les noms suivent les catalogues, et retombent sur le libellé', () => {
  const row = indexLayer({ id: 'world-ports', label: 'World ports' }, null, locales);
  assert.equal(row.noms.fr, 'Ports mondiaux');
  assert.equal(row.noms.de, 'World ports');
});

test('deux constructions du même dépôt rendent le même octet', () => {
  assert.equal(rebuild('a'), rebuild('b'));
});

test('l’index du dépôt tient les compteurs, les fiches et les couches sans données', () => {
  const text = rebuild('c');
  const index = JSON.parse(text);
  assert.equal(index.version, 'layer-search/1');
  assert.ok(index.compte.couches > 100, `couches indexées : ${index.compte.couches}`);
  assert.equal(
    index.compte.couches,
    index.compte.avecDonnees + index.compte.sansDonnees,
  );
  assert.ok(index.compte.avecFiche >= 10, 'au moins les dix fiches qualifiées');

  const byId = new Map(index.layers.map((row) => [row.id, row]));
  for (const id of [
    'world-ports',
    'nuclear',
    'basel-parking',
    'fr-paris-schools',
    'tech-h-qs',
  ]) {
    assert.ok(byId.has(id), `${id} manque à l’index`);
    assert.equal(byId.get(id).qualification, 'qualifie', `${id} n'est pas qualifiée`);
  }
  const sansDonnees = index.layers.filter((row) => !row.donnees.disponible);
  assert.ok(sansDonnees.length >= 1, 'une couche sans données doit rester indexée');
  assert.ok(text.endsWith('\n'));
});

test('l’index publié par le build est identique à la reconstruction', () => {
  const published = join(root, 'dist/data/layers-search.json');
  if (!existsSync(published)) {
    // Pas de build sur cette machine : la reconstruction déterministe suffit.
    assert.equal(rebuild('d'), rebuild('e'));
    return;
  }
  assert.equal(readFileSync(published, 'utf8'), rebuild('f'));
});

test('searchIndexText est le texte exact du fichier', () => {
  const index = buildSearchIndex({ layers: [], locales });
  assert.equal(searchIndexText(index), `${JSON.stringify(index, null, 2)}\n`);
});

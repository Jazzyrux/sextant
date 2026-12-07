import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { CATALOGUE_SECOURS } from './catalogueSecours.js';
import { beforeEach, test } from 'node:test';
import {
  NomInconnuError,
  categorieDe,
  decrireComposant,
  enregistrerComposant,
  enregistrerObjet,
  listerComposants,
  nomPublic,
  oublierComposants,
  resoudreComposant,
  resoudreObjet,
  suggestions,
} from './registre.js';

beforeEach(() => {
  oublierComposants();
});

test('un nom public se lit dans le chemin, sans extension', () => {
  assert.equal(
    nomPublic('./composants/FicheSourceLive.vue'),
    'FicheSourceLive',
  );
  assert.equal(nomPublic('composants/entete/BarreEntete.vue'), 'BarreEntete');
  assert.equal(nomPublic('./objets/objet.js'), 'objet');
});

test('la catégorie est le sous-dossier, ou « racine »', () => {
  assert.equal(categorieDe('./composants/FicheSourceLive.vue'), 'racine');
  assert.equal(categorieDe('./composants/entete/BarreEntete.vue'), 'entete');
  assert.equal(categorieDe('./objets/objet.js'), 'racine');
});

test('une faute de frappe propose le nom le plus proche', () => {
  const proches = suggestions('FicheSourceLiv', [
    'FicheSourceLive',
    'LegendeChaleur',
  ]);
  assert.deepEqual(proches, ['FicheSourceLive']);
});

test('résoudre un composant rend toujours le même composant asynchrone', () => {
  let charges = 0;
  enregistrerComposant('Essai', async () => {
    charges += 1;
    return { default: { name: 'Essai' } };
  });
  const premier = resoudreComposant('Essai');
  const second = resoudreComposant('Essai');
  assert.equal(premier, second, 'la résolution est mémoïsée');
  assert.equal(charges, 0, 'aucun chargement avant le premier rendu');
  assert.ok(premier && typeof premier === 'object');
});

test('un nom inconnu lève et nomme les proches', () => {
  enregistrerComposant('LegendeChaleur', async () => ({ default: {} }));
  assert.throws(
    () => resoudreComposant('LegendeChaleure'),
    (error) => {
      assert.ok(error instanceof NomInconnuError);
      assert.match(error.message, /LegendeChaleur/);
      return true;
    },
  );
});

test('listerComposants ne charge rien et trie par catégorie puis nom', () => {
  enregistrerComposant('B', async () => ({ default: {} }), { categorie: 'z' });
  enregistrerComposant('A', async () => ({ default: {} }), { categorie: 'a' });
  const liste = listerComposants()
    .map((entry) => entry.nom)
    .filter((nom) => nom === 'A' || nom === 'B');
  assert.deepEqual(liste, ['A', 'B']);
});

test('la description vient du meta du fichier, lue à la demande', async () => {
  let charges = 0;
  enregistrerComposant('Decrit', async () => {
    charges += 1;
    return { default: {}, meta: { description: 'une fiche' } };
  });
  assert.equal(charges, 0);
  assert.equal(await decrireComposant('Decrit'), 'une fiche');
  assert.equal(await decrireComposant('Decrit'), 'une fiche');
  assert.equal(charges, 1, 'la description est mémoïsée avec le module');
});

test('un objet se charge par son nom et rend son export par défaut', async () => {
  const objet = { nom: 'essai' };
  enregistrerObjet('essai', async () => ({ default: objet }));
  assert.equal(await resoudreObjet('essai'), objet);
});

test('un objet inconnu lève avec suggestion', async () => {
  enregistrerObjet('entreeInventaire', async () => ({ default: {} }));
  await assert.rejects(
    () => resoudreObjet('entreeInventaires'),
    /entreeInventaire/,
  );
});

test('le catalogue de secours couvre exactement les composants du disque', () => {
  // Hors Vite, c'est ce catalogue que résolvent les panneaux montés par les
  // tests. Une entrée oubliée ne casserait pas un test de registre : elle
  // casserait le montage d'un panneau, ailleurs. La comparaison est donc faite
  // ici, contre les fichiers réellement présents.
  const fichiers = readdirSync(new URL('./composants/', import.meta.url))
    .filter((nom) => nom.endsWith('.vue'))
    .map((nom) => nom.replace(/\.vue$/, ''))
    .sort();
  assert.deepEqual(Object.keys(CATALOGUE_SECOURS).sort(), fichiers);
});

test('le catalogue disque ne dépend pas d’un test de `import.meta.glob`', () => {
  // Vite substitue l’appel mais laisse l’identifiant `import.meta.glob` non
  // défini à l’exécution : une garde `typeof … === 'function'` rendait le
  // registre vide en dev comme en production — quatorze composants servis,
  // zéro listé, et le panneau des sources ne se montait plus.
  const source = readFileSync(
    new URL('./registre.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /typeof\s+import\.meta\.glob/);
  assert.match(source, /import\.meta\.glob\('\.\/composants\/\*\*\/\*\.vue'\)/);
  assert.match(source, /import\.meta\.glob\('\.\/objets\/\*\*\/\*\.js'\)/);
});

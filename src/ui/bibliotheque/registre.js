/**
 * Le registre de la bibliothèque : un nom, un fichier, un chargement à la
 * demande.
 *
 * Rien n'est importé à l'avance. `import.meta.glob` ne rend que des chargeurs
 * (`() => import(...)`), donc un composant absent de l'écran n'est jamais
 * téléchargé, et `resoudreComposant('Nom')` rend un `defineAsyncComponent`
 * mémoïsé : deux appels rendent le même composant, le second ne retélécharge
 * rien.
 *
 * Un nom inconnu lève, avec les noms les plus proches : une faute de frappe doit
 * se lire dans l'erreur, pas se deviner dans le code.
 *
 * Le registre accepte aussi des entrées explicites (`enregistrerComposant`) :
 * c'est ce qui le rend testable hors de Vite, où `import.meta.glob` n'existe
 * pas, et ce qui permettra plus tard d'enregistrer une variante sans créer de
 * fichier.
 */
import { defineAsyncComponent } from 'vue';
import { CATALOGUE_SECOURS } from './catalogueSecours.js';

/* Vite remplace chaque `import.meta.glob('…')` littéral à la compilation, où
 * qu'il se trouve — un `try` autour de l'appel ne l'empêche pas. Sous
 * `node --test`, l'identifiant `import.meta.glob` n'existe pas : l'appel lève un
 * TypeError, que le `catch` ramène à un catalogue disque vide. Garder les deux
 * appels littéraux est la condition de la substitution ; les garder dans le
 * `try` est la condition du test. */
let CHEMINS_COMPOSANTS = {};
let CHEMINS_OBJETS = {};
try {
  CHEMINS_COMPOSANTS = import.meta.glob('./composants/**/*.vue');
  CHEMINS_OBJETS = import.meta.glob('./objets/**/*.js');
} catch {
  /* node --test : pas de glob, donc pas d'entrée de disque. */
}

/** `ComposantFiltre` pour `composants/ComposantFiltre.vue`. */
export function nomPublic(chemin) {
  const fichier = String(chemin).split('/').pop() || '';
  return fichier.replace(/\.(vue|js|mjs)$/i, '');
}

/** `Entete` pour `composants/entete/BarreEntete.vue`, `racine` sinon. */
export function categorieDe(chemin) {
  const morceaux = String(chemin).split('/');
  const dossier = morceaux.length > 2 ? morceaux[morceaux.length - 2] : '';
  return !dossier || dossier === 'composants' || dossier === 'objets'
    ? 'racine'
    : dossier;
}

function distance(a, b) {
  const gauche = String(a).toLowerCase();
  const droite = String(b).toLowerCase();
  const lignes = gauche.length + 1;
  const colonnes = droite.length + 1;
  let precedente = Array.from({ length: colonnes }, (_, index) => index);
  for (let ligne = 1; ligne < lignes; ligne += 1) {
    const courante = [ligne];
    for (let colonne = 1; colonne < colonnes; colonne += 1) {
      const cout = gauche[ligne - 1] === droite[colonne - 1] ? 0 : 1;
      courante[colonne] = Math.min(
        precedente[colonne] + 1,
        courante[colonne - 1] + 1,
        precedente[colonne - 1] + cout,
      );
    }
    precedente = courante;
  }
  return precedente[colonnes - 1];
}

/** Les noms les plus proches, du plus proche au plus lointain. */
export function suggestions(nom, noms, limite = 3) {
  const cible = String(nom || '');
  return [...noms]
    .map((candidat) => ({ candidat, ecart: distance(cible, candidat) }))
    .filter(({ ecart, candidat }) => ecart <= Math.max(3, candidat.length / 3))
    .sort((gauche, droite) => gauche.ecart - droite.ecart)
    .slice(0, limite)
    .map(({ candidat }) => candidat);
}

export class NomInconnuError extends Error {
  constructor(genre, nom, noms) {
    const proches = suggestions(nom, noms);
    const piste = proches.length
      ? ` — proche de ${proches.map((entry) => `« ${entry} »`).join(', ')}`
      : '';
    super(
      `${genre} inconnu : « ${nom} »${piste}. ${noms.length} ${genre}(s) dans la bibliothèque.`,
    );
    this.name = 'NomInconnuError';
    this.genre = genre;
    this.nom = nom;
    this.proches = proches;
  }
}

const composants = new Map();
const objets = new Map();
const asyncs = new Map();

/** Ajoute (ou remplace) un composant sans passer par le disque. */
export function enregistrerComposant(nom, chargeur, options = {}) {
  if (typeof chargeur !== 'function')
    throw new TypeError(`le chargeur de « ${nom} » doit être une fonction`);
  composants.set(String(nom), {
    nom: String(nom),
    categorie: options.categorie || 'racine',
    chemin: options.chemin || '',
    description: options.description || '',
    chargeur,
  });
}

/** Ajoute (ou remplace) un objet sans passer par le disque. */
export function enregistrerObjet(nom, chargeur, options = {}) {
  if (typeof chargeur !== 'function')
    throw new TypeError(`le chargeur de « ${nom} » doit être une fonction`);
  objets.set(String(nom), {
    nom: String(nom),
    categorie: options.categorie || 'racine',
    chemin: options.chemin || '',
    chargeur,
  });
}

for (const [chemin, chargeur] of Object.entries(CHEMINS_COMPOSANTS)) {
  const nom = nomPublic(chemin);
  composants.set(nom, {
    nom,
    categorie: categorieDe(chemin),
    chemin,
    description: '',
    chargeur,
  });
}

for (const [chemin, chargeur] of Object.entries(CHEMINS_OBJETS)) {
  const nom = nomPublic(chemin);
  objets.set(nom, {
    nom,
    categorie: categorieDe(chemin),
    chemin,
    description: '',
    chargeur,
  });
}

/* Hors Vite — `node --test` — le glob a levé et le catalogue disque est vide.
 * Les tests montent les vrais panneaux, qui résolvent les mêmes noms : le
 * catalogue de secours prend alors le relais, avec les mêmes chargeurs à la
 * demande. Sous Vite, ce bloc ne s'exécute jamais : le glob a déjà rempli le
 * catalogue. */
if (!composants.size) {
  for (const [nom, chargeur] of Object.entries(CATALOGUE_SECOURS)) {
    composants.set(nom, {
      nom,
      categorie: 'racine',
      chemin: `./composants/${nom}.vue`,
      description: '',
      chargeur,
    });
  }
}

/** Le catalogue des composants : nom, catégorie, chemin. Aucun import. */
export function listerComposants() {
  return [...composants.values()]
    .map(({ nom, categorie, chemin }) => ({ nom, categorie, chemin }))
    .sort(
      (gauche, droite) =>
        gauche.categorie.localeCompare(droite.categorie) ||
        gauche.nom.localeCompare(droite.nom),
    );
}

/** Le catalogue des objets de données. Aucun import. */
export function listerObjets() {
  return [...objets.values()]
    .map(({ nom, categorie, chemin }) => ({ nom, categorie, chemin }))
    .sort(
      (gauche, droite) =>
        gauche.categorie.localeCompare(droite.categorie) ||
        gauche.nom.localeCompare(droite.nom),
    );
}

/** Le composant asynchrone mémoïsé, à poser dans `<component :is>`. */
export function resoudreComposant(nom) {
  const entree = composants.get(String(nom));
  if (!entree)
    throw new NomInconnuError('composant', nom, [...composants.keys()]);
  if (!asyncs.has(entree.nom)) {
    asyncs.set(
      entree.nom,
      defineAsyncComponent(async () => {
        const module = await entree.chargeur();
        return module?.default ?? module;
      }),
    );
  }
  return asyncs.get(entree.nom);
}

/** L'objet (defineObjet) chargé à la demande : `await resoudreObjet('…')`. */
export async function resoudreObjet(nom) {
  const entree = objets.get(String(nom));
  if (!entree) throw new NomInconnuError('objet', nom, [...objets.keys()]);
  const module = await entree.chargeur();
  return module?.default ?? module;
}

/**
 * La description d'un composant : son bloc `<script>` exporte
 * `const meta = { description }`. Elle se lit en chargeant le module, donc à la
 * demande — jamais au démarrage.
 */
export async function decrireComposant(nom) {
  const entree = composants.get(String(nom));
  if (!entree)
    throw new NomInconnuError('composant', nom, [...composants.keys()]);
  if (entree.description) return entree.description;
  try {
    const module = await entree.chargeur();
    const description = module?.meta?.description;
    if (typeof description === 'string' && description.trim()) {
      entree.description = description.trim();
      return entree.description;
    }
  } catch {
    // Un composant qui ne se charge pas reste listé : le studio montre
    // l'échec, il ne fait pas tomber le catalogue.
  }
  return '';
}

/** Vide la mémoïsation ; les chargeurs enregistrés restent. */
export function oublierComposants() {
  asyncs.clear();
}

export const registre = Object.freeze({
  listerComposants,
  listerObjets,
  resoudreComposant,
  resoudreObjet,
  decrireComposant,
  enregistrerComposant,
  enregistrerObjet,
});

/**
 * La bibliothèque front, lue sur le disque.
 *
 * Elle vit dans `src/shell/` : les composants `.vue` de `src/shell/ui/` (le kit
 * shadcn-vue du produit) et de `src/shell/sheets/`, et les modules `.js` du
 * shell (`layers.js`, `map.js`, `siteData.js`, `lib/`…). Un ancien chemin
 * `src/ui/bibliotheque/` reste accepté s'il réapparaît. Rien n'est importé ici :
 * un agent demande le catalogue ou le source d'une entrée, et ce module répond
 * depuis le système de fichiers. Un dossier absent est rendu `absente`, jamais
 * comme une bibliothèque vide.
 *
 * Zéro dépendance : `node:fs` et `node:path` seulement.
 */

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export const BIBLIOTHEQUE_REL = path.join('src', 'shell');
export const RACINES_COMPOSANTS = Object.freeze([
  path.join('src', 'shell', 'ui'),
  path.join('src', 'shell', 'sheets'),
  path.join('src', 'ui', 'bibliotheque', 'composants'),
]);
export const RACINES_OBJETS = Object.freeze([
  path.join('src', 'ui', 'bibliotheque', 'objets'),
  path.join('src', 'shell', 'objets'),
  path.join('src', 'shell'),
]);
export const MAX_CONTENU = 200_000;

/** Clé insensible à la casse et aux accents, `carte-statut` = `CarteStatut`. */
export function normaliserNom(nom) {
  return String(nom ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const relatif = (racine, plein) =>
  path.relative(racine, plein).split(path.sep).join('/');

async function fichiersSous(dossier, extensions) {
  if (!existsSync(dossier)) return [];
  const sortie = [];
  const parcourir = async (courant) => {
    const entrees = await readdir(courant, { withFileTypes: true });
    for (const entree of entrees.sort((a, b) => a.name.localeCompare(b.name))) {
      const plein = path.join(courant, entree.name);
      if (entree.isDirectory()) {
        await parcourir(plein);
      } else if (
        extensions.some((extension) => entree.name.endsWith(extension)) &&
        !entree.name.endsWith('.test.mjs') &&
        !entree.name.endsWith('.d.ts')
      ) {
        sortie.push(plein);
      }
    }
  };
  await parcourir(dossier);
  return sortie;
}

async function decrire(plein, racine, categorie, role) {
  const source = await readFile(plein, 'utf8');
  const nom = path.basename(plein, path.extname(plein));
  return {
    nom,
    categorie,
    role,
    fichier: relatif(racine, plein),
    lignes: source.split('\n').length,
    octets: Buffer.byteLength(source, 'utf8'),
  };
}

/** La catégorie d'une entrée : son dossier sous la racine, ou `racine`. */
function categorieDe(dossierRacine, plein) {
  const sous = path.dirname(path.relative(dossierRacine, plein));
  return sous === '.' || sous === '' ? 'racine' : sous.split(path.sep)[0];
}

/**
 * Le catalogue complet : composants, objets, totaux, et les racines réellement
 * lues (une racine absente n'est pas comptée, elle est listée à part).
 */
export async function listerBibliotheque(racine, { limite = 0 } = {}) {
  const composants = [];
  const objets = [];
  const racinesLues = [];
  const racinesAbsentes = [];

  for (const rel of RACINES_COMPOSANTS) {
    const dossier = path.join(racine, rel);
    if (!existsSync(dossier)) {
      racinesAbsentes.push(rel.split(path.sep).join('/'));
      continue;
    }
    racinesLues.push(rel.split(path.sep).join('/'));
    for (const plein of await fichiersSous(dossier, ['.vue'])) {
      composants.push(
        await decrire(plein, racine, categorieDe(dossier, plein), 'composant'),
      );
    }
  }

  const vus = new Set();
  for (const rel of RACINES_OBJETS) {
    const dossier = path.join(racine, rel);
    if (!existsSync(dossier)) {
      racinesAbsentes.push(rel.split(path.sep).join('/'));
      continue;
    }
    racinesLues.push(rel.split(path.sep).join('/'));
    for (const plein of await fichiersSous(dossier, ['.js'])) {
      const fichier = relatif(racine, plein);
      // `src/shell` contient déjà `src/shell/ui` : un même fichier ne doit pas
      // être listé deux fois.
      if (vus.has(fichier)) continue;
      vus.add(fichier);
      objets.push(await decrire(plein, racine, categorieDe(dossier, plein), 'objet'));
    }
  }

  const total = composants.length + objets.length;
  // Un agent qui demande le catalogue n'a pas besoin de 480 entrées dans son
  // contexte : `limite` tronque chaque liste et le dit, le total restant exact.
  const plafond = Number.isFinite(limite) && limite > 0 ? Math.floor(limite) : 0;
  const composantsRendus = plafond ? composants.slice(0, plafond) : composants;
  const objetsRendus = plafond ? objets.slice(0, plafond) : objets;
  return {
    etat: total > 0 ? 'ok' : 'absente',
    chemin: BIBLIOTHEQUE_REL.split(path.sep).join('/'),
    racines: racinesLues,
    racinesAbsentes,
    composants: composantsRendus,
    objets: objetsRendus,
    // Conservé pour les lecteurs d'origine : ce champ listait les .js hors
    // composants/objets ; ils sont désormais dans `objets`.
    registre: [],
    total,
    tronque: Boolean(plafond && total > composantsRendus.length + objetsRendus.length),
  };
}

function distance(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      m[i][j] = Math.min(
        m[i - 1][j] + 1,
        m[i][j - 1] + 1,
        m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return m[a.length][b.length];
}

/** Noms proches d'un nom inconnu : un refus qui aide au lieu de bloquer. */
export function suggestions(nom, catalogue, limite = 5) {
  const cible = normaliserNom(nom);
  return catalogue
    .map((entree) => ({ entree, d: distance(cible, normaliserNom(entree.nom)) }))
    .filter(({ d }) => d <= Math.max(3, Math.ceil(cible.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, limite)
    .map(({ entree }) => entree.nom);
}

/** Le source d'une entrée, par son nom, avec le refus de la bibliothèque. */
export async function lireEntree(racine, nom) {
  const catalogue = await listerBibliotheque(racine);
  if (catalogue.etat !== 'ok') return catalogue;
  const toutes = [...catalogue.composants, ...catalogue.objets];
  const cible = normaliserNom(nom);
  const trouvee =
    toutes.find((entree) => normaliserNom(entree.nom) === cible) ??
    toutes.find((entree) => normaliserNom(entree.fichier) === cible) ??
    toutes.find(
      (entree) =>
        normaliserNom(entree.nom).startsWith(cible) && cible.length > 0,
    );
  if (!trouvee) {
    return {
      etat: 'inconnu',
      nom,
      suggestions: suggestions(nom, toutes),
      total: toutes.length,
    };
  }
  const plein = path.join(racine, trouvee.fichier);
  const source = await readFile(plein, 'utf8');
  const tronque = source.length > MAX_CONTENU;
  return {
    ...trouvee,
    etat: 'ok',
    tronque,
    contenu: tronque ? source.slice(0, MAX_CONTENU) : source,
  };
}

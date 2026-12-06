/**
 * The front-end library, read from disk.
 *
 * The library lives in `src/ui/bibliotheque/`: `composants/**\/*.vue` and
 * `objets/**\/*.js`. Nothing is imported here — an agent asks for the catalogue
 * or for one file's source, and this module answers from the filesystem. A
 * missing directory is reported as `absente`, never as an empty library.
 *
 * Zero dependencies: `node:fs` only.
 */

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export const BIBLIOTHEQUE_REL = path.join('src', 'ui', 'bibliotheque');
export const MAX_CONTENU = 200_000;

/** Accent- and case-insensitive key, so `carte-statut` and `CarteStatut` meet. */
export function normaliserNom(nom) {
  return String(nom ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function fichiersSous(dossier, ext) {
  if (!existsSync(dossier)) return [];
  const sortie = [];
  const parcourir = async (courant) => {
    const entrees = await readdir(courant, { withFileTypes: true });
    for (const entree of entrees.sort((a, b) => a.name.localeCompare(b.name))) {
      const plein = path.join(courant, entree.name);
      if (entree.isDirectory()) {
        await parcourir(plein);
      } else if (entree.name.endsWith(ext)) {
        sortie.push(plein);
      }
    }
  };
  await parcourir(dossier);
  return sortie;
}

async function decrire(plein, racine, categorie) {
  const source = await readFile(plein, 'utf8');
  const nom = path.basename(plein, path.extname(plein));
  return {
    nom,
    categorie,
    fichier: path.relative(racine, plein).split(path.sep).join('/'),
    lignes: source.split('\n').length,
    octets: Buffer.byteLength(source, 'utf8'),
  };
}

/** The whole library: components, objects, totals, and where it was read. */
export async function listerBibliotheque(racine) {
  const base = path.join(racine, BIBLIOTHEQUE_REL);
  if (!existsSync(base)) {
    return { etat: 'absente', chemin: path.relative(racine, base).split(path.sep).join('/'), composants: [], objets: [], total: 0 };
  }
  const composants = [];
  for (const plein of await fichiersSous(path.join(base, 'composants'), '.vue')) {
    composants.push(await decrire(plein, racine, 'composants'));
  }
  const objets = [];
  for (const plein of await fichiersSous(path.join(base, 'objets'), '.js')) {
    objets.push(await decrire(plein, racine, 'objets'));
  }
  const autres = await fichiersSous(base, '.js');
  return {
    etat: 'ok',
    chemin: path.relative(racine, base).split(path.sep).join('/'),
    composants,
    objets,
    total: composants.length + objets.length,
    registre: autres
      .map((plein) => path.relative(racine, plein).split(path.sep).join('/'))
      .filter((f) => !f.startsWith(`${BIBLIOTHEQUE_REL.split(path.sep).join('/')}/composants/`) && !f.startsWith(`${BIBLIOTHEQUE_REL.split(path.sep).join('/')}/objets/`)),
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

/** Names close to an unknown one — a refusal that helps instead of stonewalling. */
export function suggestions(nom, catalogue, limite = 5) {
  const cible = normaliserNom(nom);
  return catalogue
    .map((entree) => ({ entree, d: distance(cible, normaliserNom(entree.nom)) }))
    .filter(({ d }) => d <= Math.max(3, Math.ceil(cible.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, limite)
    .map(({ entree }) => entree.nom);
}

/** One entry's source, by name, with the library's own refusal when unknown. */
export async function lireEntree(racine, nom) {
  const catalogue = await listerBibliotheque(racine);
  if (catalogue.etat !== 'ok') return catalogue;
  const toutes = [...catalogue.composants, ...catalogue.objets];
  const cible = normaliserNom(nom);
  const trouvee = toutes.find((entree) => normaliserNom(entree.nom) === cible)
    ?? toutes.find((entree) => normaliserNom(entree.fichier).endsWith(cible) && cible.length > 0);
  if (!trouvee) {
    return { etat: 'inconnu', nom, suggestions: suggestions(nom, toutes), total: toutes.length };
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

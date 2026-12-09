/**
 * `coffre` — lecture du coffre Obsidian `obsidian/` pour l'agent.
 *
 * Le coffre est figé : ce module ne lit que, n'écrit rien. Il rend des statuts
 * honnêtes (`ok`, `absente`, `inconnu`, `refus`) et ne suppose jamais qu'une
 * note existe. `CONTEXTE.md` est le point d'entrée ; `INDEX.md` donne le plan.
 */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const COFFRE = 'obsidian';
export const DOCUMENTS = {
  contexte: 'CONTEXTE.md',
  index: 'INDEX.md',
  taches: 'TACHES-GLOBALES.md',
};

const MARQUEUR = /^---\s*$/;

const sansAccents = (texte) =>
  texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function cheminSur(racine, relatif) {
  const coffre = path.join(racine, COFFRE);
  const cible = path.resolve(coffre, relatif);
  if (cible !== coffre && !cible.startsWith(coffre + path.sep)) return null;
  return cible;
}

function lireBrut(racine, relatif) {
  const cible = cheminSur(racine, relatif);
  if (!cible) return null;
  try {
    return readFileSync(cible, 'utf8');
  } catch (cause) {
    if (cause?.code === 'ENOENT' || cause?.code === 'ENOTDIR') return null;
    throw cause;
  }
}

/** YAML d'en-tête, sans dépendance : clés simples `cle: valeur`. */
export function enteteYaml(texte) {
  const lignes = texte.split('\n');
  if (!MARQUEUR.test(lignes[0] ?? '')) return null;
  const fin = lignes.findIndex((ligne, index) => index > 0 && MARQUEUR.test(ligne));
  if (fin < 0) return null;
  const entete = {};
  for (const ligne of lignes.slice(1, fin)) {
    const separe = ligne.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!separe) continue;
    entete[separe[1]] = separe[2].trim().replace(/^["']|["']$/g, '');
  }
  return entete;
}

function document(racine, relatif) {
  const texte = lireBrut(racine, relatif);
  if (texte === null) {
    return { etat: 'absente', document: `${COFFRE}/${relatif}`, texte: null };
  }
  return {
    etat: 'ok',
    document: `${COFFRE}/${relatif}`,
    octets: Buffer.byteLength(texte, 'utf8'),
    lignes: texte.split('\n').length,
    entete: enteteYaml(texte),
    texte,
  };
}

/** Toutes les notes du coffre, chemins relatifs au coffre, triés. */
export function listerNotes(racine) {
  const coffre = path.join(racine, COFFRE);
  let entrees;
  try {
    entrees = readdirSync(coffre, { withFileTypes: true });
  } catch (cause) {
    if (cause?.code === 'ENOENT') return [];
    throw cause;
  }
  const notes = [];
  const visiter = (dossier) => {
    for (const entree of readdirSync(dossier, { withFileTypes: true })) {
      const absolu = path.join(dossier, entree.name);
      if (entree.isDirectory()) visiter(absolu);
      else if (entree.isFile() && entree.name.endsWith('.md')) {
        notes.push(path.relative(coffre, absolu).split(path.sep).join('/'));
      }
    }
  };
  for (const entree of entrees) {
    if (entree.isDirectory()) visiter(path.join(coffre, entree.name));
    else if (entree.isFile() && entree.name.endsWith('.md')) notes.push(entree.name);
  }
  return notes.sort();
}

/** Lit un document du coffre par son chemin relatif, texte brut et en-tête. */
export function lireDocument(racine, relatif) {
  return document(racine, relatif);
}

/** `CONTEXTE.md` — le point d'entrée du coffre. */
export function lireContexte(racine) {
  return document(racine, DOCUMENTS.contexte);
}

/** `INDEX.md` — le plan global et les thèmes transverses. */
export function lireIndex(racine) {
  return document(racine, DOCUMENTS.index);
}

/** Lit une note précise, par chemin relatif au coffre (`volumes/vol-05/...`). */
export function lireNote(racine, { note }) {
  if (typeof note !== 'string' || !note.trim()) return { etat: 'refus', erreur: 'note vide' };
  let relatif = note.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (relatif.startsWith(`${COFFRE}/`)) relatif = relatif.slice(COFFRE.length + 1);
  if (!relatif.endsWith('.md')) relatif += '.md';
  if (relatif.startsWith('/') || relatif.split('/').includes('..')) {
    return { etat: 'refus', erreur: `chemin hors du coffre : ${note}` };
  }
  const lu = document(racine, relatif);
  if (lu.etat === 'ok') return { ...lu, note: relatif };
  const sansExtension = relatif.replace(/\.md$/, '');
  const coupe = sansExtension.lastIndexOf('/');
  const dossier = coupe >= 0 ? sansAccents(sansExtension.slice(0, coupe)) : '';
  const jeton = sansAccents(sansExtension.slice(coupe + 1));
  const suggestions = listerNotes(racine)
    .filter((candidat) => {
      const sansExt = sansAccents(candidat.replace(/\.md$/, ''));
      if (!sansExt.slice(sansExt.lastIndexOf('/') + 1).includes(jeton)) return false;
      return !dossier || sansExt.startsWith(`${dossier}/`);
    })
    .slice(0, 8);
  return { etat: 'inconnu', note: relatif, document: `${COFFRE}/${relatif}`, suggestions };
}

/** Recherche une chaîne dans toutes les notes ; insensible à la casse et aux accents. */
export function chercher(racine, { requete, volume, limite = 20, motEntier = false }) {
  if (typeof requete !== 'string' || !requete.trim()) {
    return { etat: 'refus', erreur: 'requete vide' };
  }
  const aiguille = sansAccents(requete.trim());
  const correspond = (ligne) => {
    if (!motEntier || /\s/.test(aiguille)) return ligne.includes(aiguille);
    return ligne.split(/[^\p{L}\p{N}]+/u).includes(aiguille);
  };
  const prefixe = volume ? `volumes/${volume}/` : null;
  const notes = listerNotes(racine).filter((note) => !prefixe || note.startsWith(prefixe));
  const resultats = [];
  const notesTouchees = new Set();
  const volumesTouches = new Set();
  let occurrences = 0;
  for (const note of notes) {
    const texte = lireBrut(racine, note);
    if (texte === null) continue;
    const lignes = texte.split('\n');
    for (let index = 0; index < lignes.length; index += 1) {
      if (!correspond(sansAccents(lignes[index]))) continue;
      occurrences += 1;
      notesTouchees.add(note);
      const volumeDeLaNote = note.match(/^volumes\/(vol-\d+)\//);
      if (volumeDeLaNote) volumesTouches.add(volumeDeLaNote[1]);
      if (resultats.length < limite) {
        resultats.push({
          note,
          ligne: index + 1,
          extrait: lignes[index].trim().slice(0, 240),
        });
      }
    }
  }
  return {
    etat: 'ok',
    requete: requete.trim(),
    volume: volume ?? null,
    notes_fouillees: notes.length,
    occurrences,
    notes_touchees: notesTouchees.size,
    volumes_touches: [...volumesTouches].sort(),
    resultats,
    tronque: occurrences > resultats.length,
  };
}

/** Les 52 actions consolidées de `TACHES-GLOBALES.md`, par thème A–J. */
export function listerTachesGlobales(racine, { theme } = {}) {
  const lu = document(racine, DOCUMENTS.taches);
  if (lu.etat !== 'ok') return lu;
  const themes = [];
  let courant = null;
  for (const ligne of lu.texte.split('\n')) {
    const titre = ligne.match(/^##\s+([A-J])\.\s+(.*)$/);
    if (titre) {
      courant = { code: titre[1], titre: titre[2].trim(), actions: [] };
      themes.push(courant);
      continue;
    }
    const action = ligne.match(/^-\s+\[[ x]\]\s+\*\*([A-J]\d+)\*\*\s+(.*)$/);
    if (action && courant) {
      courant.actions.push({ code: action[1], theme: courant.code, texte: action[2].trim() });
    }
  }
  const total = themes.reduce((somme, groupe) => somme + groupe.actions.length, 0);
  if (theme) {
    const voulu = String(theme).trim().toUpperCase();
    const choisi = themes.find((groupe) => groupe.code === voulu || sansAccents(groupe.titre) === sansAccents(String(theme)));
    if (!choisi) {
      return { etat: 'inconnu', theme: String(theme), themes: themes.map((groupe) => `${groupe.code}. ${groupe.titre}`) };
    }
    return { etat: 'ok', source: lu.document, theme: `${choisi.code}. ${choisi.titre}`, actions: choisi.actions, total_actions: choisi.actions.length };
  }
  return { etat: 'ok', source: lu.document, themes, total_actions: total };
}

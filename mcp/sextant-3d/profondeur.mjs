#!/usr/bin/env node
/**
 * `profondeur` — vérificateur de la couche de profondeur (structure de note v2).
 *
 *   node mcp/sextant-3d/profondeur.mjs <note.md> [--root <dépôt>]
 *
 * Contrôle ce qui est mécanisable : les douze sections, dans l'ordre ; au moins
 * trois citations exactes avec page ; au moins deux volumes liés ; le lien vers
 * le glossaire. Le reste — pas de chiffre inventé, pas de citation paraphrasée,
 * pas de conclusion au-delà de la page — se juge à la lecture et reste écrit
 * dans `docs/COFFRE-PROFONDEUR.md`.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SECTIONS = [
  'Idée',
  'Chiffres',
  'Définitions',
  'Décisions',
  'Points ouverts',
  'Engagements',
  'Page par page',
  'Citations exactes',
  'Ce que la page affirme sans le prouver',
  'Tensions',
  'Conséquences produit et exploitation',
  'Questions à trancher par Jules Riva',
];

const CITATION = /«[^»]+»\s*\(p\.\s*\d+(?:\s*[-–]\s*\d+)?\)/u;
const LIEN_VOLUME = /\[\[volumes\/(vol-\d+)\//g;
const LIEN_GLOSSAIRE = /\[\[GLOSSAIRE(\||\]\])/;

const echapper = (texte) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Vérifie le texte d'une note. Rend `{ etat, citations, volumes, manques }` ;
 * `etat` vaut `ok` seulement si `manques` est vide.
 */
export function verifierNote(texte) {
  const manques = [];
  let position = -1;
  for (const section of SECTIONS) {
    const motif = new RegExp(`^##\\s+(?:\\d+\\.\\s*)?${echapper(section)}\\s*$`, 'm');
    const trouve = texte.search(motif);
    if (trouve < 0) {
      manques.push(`section manquante : ${section}`);
      continue;
    }
    if (trouve < position) manques.push(`section hors ordre : ${section}`);
    else position = trouve;
  }
  const citations = texte.split('\n').filter((ligne) => CITATION.test(ligne)).length;
  if (citations < 3) manques.push(`citations exactes avec page : ${citations} (minimum 3)`);
  const volumes = [...new Set([...texte.matchAll(LIEN_VOLUME)].map((trouve) => trouve[1]))].sort();
  if (volumes.length < 2) manques.push(`liens croisés entre volumes : ${volumes.length} volume(s) (minimum 2)`);
  if (!LIEN_GLOSSAIRE.test(texte)) manques.push('lien vers le glossaire : [[GLOSSAIRE]] manquant');
  return { etat: manques.length ? 'incomplet' : 'ok', citations, volumes, manques };
}

/** Lit une note sur disque et la vérifie ; le chemin doit rester dans `racine`. */
export function verifierFichier(racine, fichier) {
  const base = path.resolve(racine);
  const cible = path.resolve(base, fichier);
  if (cible !== base && !cible.startsWith(base + path.sep)) {
    return { etat: 'refus', erreur: `chemin hors du dépôt : ${fichier}`, manques: [] };
  }
  if (!existsSync(cible)) return { etat: 'refus', erreur: `note absente : ${fichier}`, manques: [] };
  return { fichier: path.relative(base, cible).split(path.sep).join('/'), ...verifierNote(readFileSync(cible, 'utf8')) };
}

const ICI = path.dirname(fileURLToPath(import.meta.url));

function principal() {
  const args = process.argv.slice(2);
  const position = args.findIndex((argument) => !argument.startsWith('--'));
  const note = position >= 0 ? args[position] : null;
  const drapeau = args.indexOf('--root');
  const racine = path.resolve(drapeau >= 0 && args[drapeau + 1] ? args[drapeau + 1] : path.resolve(ICI, '..', '..'));
  if (!note) {
    process.stderr.write('usage : node mcp/sextant-3d/profondeur.mjs <note.md> [--root <dépôt>]\n');
    process.exitCode = 2;
    return;
  }
  const resultat = verifierFichier(racine, note);
  process.stdout.write(`${JSON.stringify(resultat, null, 2)}\n`);
  process.exitCode = resultat.etat === 'ok' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal();

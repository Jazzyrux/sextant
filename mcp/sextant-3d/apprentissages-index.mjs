#!/usr/bin/env node
/**
 * `apprentissages-index` — tient `obsidian/apprentissages/00-index.md` à jour.
 *
 *   node mcp/sextant-3d/apprentissages-index.mjs [--root <dépôt>] [--check]
 *
 * Sans option : réécrit l'index depuis le disque et affiche le compte.
 * `--check` : n'écrit rien, sort en code 1 si l'index n'est pas à jour.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ecrireIndex, indexAJour } from './apprentissages.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const indexDrapeau = (drapeau) => args.indexOf(drapeau);
const RACINE = path.resolve(
  indexDrapeau('--root') >= 0 && args[indexDrapeau('--root') + 1]
    ? args[indexDrapeau('--root') + 1]
    : path.resolve(ICI, '..', '..'),
);
const VERIFIER = indexDrapeau('--check') >= 0;

if (VERIFIER) {
  const aJour = indexAJour(RACINE);
  process.stdout.write(
    aJour
      ? `apprentissages/00-index.md est à jour\n`
      : `apprentissages/00-index.md n'est pas à jour : lancer node mcp/sextant-3d/apprentissages-index.mjs\n`,
  );
  process.exitCode = aJour ? 0 : 1;
} else {
  const ecrit = ecrireIndex(RACINE);
  process.stdout.write(
    `${ecrit.fichier} réécrit : ${ecrit.total} entrée(s), ${ecrit.ignorees} fichier(s) ignoré(s), ${ecrit.octets} octets\n`,
  );
}

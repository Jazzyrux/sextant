/**
 * Écriture JSON — une seule version, la plus sûre.
 *
 * Un lecteur ne doit jamais voir un fichier à moitié écrit, et un arrêt ne doit
 * laisser que l'ancien contenu ou le nouveau, jamais un mélange. L'écriture
 * passe donc par un fichier temporaire renommé d'un coup.
 *
 * Le nom du temporaire porte un compteur : deux écritures du même processus ne
 * se disputent pas le même fichier, et un temporaire laissé par un arrêt ne
 * bloque pas la suivante. Le fichier écrit est le même partout : deux espaces
 * d'indentation et un saut de ligne final, pour qu'un fichier d'état se lise et
 * se compare comme les autres.
 */

import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

let temporary = 0;

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  temporary += 1;
  const name = `${file}.${process.pid}.${temporary}.tmp`;
  writeFileSync(name, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(name, file);
}

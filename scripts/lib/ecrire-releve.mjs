/**
 * Écrit un relevé cuit dans le paquet publié, sans jamais le salir pour rien.
 *
 * Un site publié est statique : les routes `/api/…` y rendent la page
 * elle-même. Chaque relevé est donc un fichier de `public/data/`, écrit au
 * build (ou par `npm run <nom>:snapshot`) et copié tel quel dans `dist/`.
 *
 * Le fichier n'est réécrit que si son contenu change : un build ne laisse pas
 * l'arbre de travail modifié. `--check` compare sans écrire et sort en 1 quand
 * le fichier a dérivé.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Le texte exact d'un relevé, pour comparer avant d'écrire. */
export function texteReleve(payload) {
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/**
 * @param {{path: string, payload: unknown, check?: boolean, label?: string}} options
 * @returns {Promise<{written: boolean, upToDate: boolean, count: number}>}
 */
export async function ecrireReleve({ path, payload, check = false, label }) {
  const text = texteReleve(payload);
  let previous = null;
  try {
    previous = await readFile(path, 'utf8');
  } catch {
    previous = null;
  }
  const name = label || path;
  if (previous === text) {
    console.log(`${name} est déjà à jour`);
    return { written: false, upToDate: true, count: 0 };
  }
  if (check) {
    console.error(`${name} n'est pas à jour : relancez l'export`);
    return { written: false, upToDate: false, count: 0 };
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  console.log(`${name} écrit`);
  return { written: true, upToDate: false, count: 1 };
}

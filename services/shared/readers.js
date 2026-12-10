import { readFileSync } from 'node:fs';

const SANS_REPLI = Symbol('readJson sans repli');

/**
 * Lit un fichier JSON en texte.
 *
 * Sans repli explicite, une erreur de lecture ou de syntaxe remonte à
 * l'appelant : le module n'avale rien. Un appelant qui tolère un fichier
 * absent ou illisible passe son repli, par exemple `readJson(file, null)`.
 */
export function readJson(file, fallback = SANS_REPLI) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (fallback === SANS_REPLI) throw error;
    return fallback;
  }
}

/**
 * Lectures numériques partagées.
 *
 * `finite` lit une mesure courante : la virgule est un séparateur décimal.
 * `stat` lit une statistique publiée : la virgule sépare les milliers, et les
 * symboles monétaires, espaces et espaces insécables sont ignorés.
 * `num` lit un champ brut : `Number` seul, sans virgule décimale ; une chaîne
 * vide vaut `0`, comme `Number('')`.
 * Un champ nul ou illisible donne `null`, jamais zéro.
 */

export function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const numeric = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(numeric) ? numeric : null;
}

/** Lecture stricte : `Number` seul, sans virgule décimale et sans symbole. */
export function num(value) {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Variante stricte : chaîne vide, `null` et `undefined` donnent `null`. */
export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function stat(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value)
    .replace(/\u00a0/g, ' ')
    .replace(/[$£€\s]/g, '')
    .replace(/,/g, '');
  const numeric = Number(cleaned);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Compte les éléments d'une liste ou les clés d'un objet. Le reste donne 0. */
export function count(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  return typeof value === 'object' ? Object.keys(value).length : 0;
}

/** Date ISO à partir d'un nombre de secondes ou de millisecondes, ou d'un texte. */
export function iso(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(number)) return null;
  const date = new Date(number < 1e12 ? number * 1000 : number);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Niveau atteint pour un total d'expérience, avec la pente `levelK`. */
export function levelForXp(xp, levelK = 25) {
  const value = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * value) / levelK)) / 2));
}

/** Empreinte FNV-1a 32 bits, stable entre les exécutions. */
export function hash(value) {
  let result = 2166136261;
  for (const char of String(value)) {
    result ^= char.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

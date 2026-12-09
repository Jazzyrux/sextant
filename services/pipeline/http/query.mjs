/* Couche 4 — lecture des paramètres de requête. Aucune règle métier. */

/** Un plafond explicite : absent prend le défaut, `0` reste « tout ». */
export function limitParam(url, name, fallback) {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Une bbox `west,south,east,north` ; illisible vaut « pas de bbox ». */
export function bboxParam(url) {
  const raw = url.searchParams.get('bbox');
  if (!raw) return null;
  const parts = raw.split(',').map((part) => Number(part.trim()));
  return parts.length === 4 && parts.every(Number.isFinite) ? parts : null;
}

/** Un booléen d'URL : `1` ou `true`. */
export function flagParam(url, name) {
  const raw = url.searchParams.get(name);
  return raw === '1' || raw === 'true';
}

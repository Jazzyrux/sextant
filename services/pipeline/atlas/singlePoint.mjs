/**
 * Un point unique ne couvre pas un pays.
 *
 * Le défaut mesuré : un portail dont le recensement n'a rien localisé se
 * retrouvait publié avec un seul point, au centre du pays, comme si ce point
 * était une donnée du portail. Un point de couverture est honnête seulement
 * quand il le dit : `census.fallback === true` et la raison chiffrée du repli.
 * Autrement, le relevé est refusé, et le refus se date dans
 * `docs/COUCHES-INDISPONIBLES.md`.
 *
 * La même fonction lit le relevé avant publication (forme de l'atlas) et le
 * relevé publié (forme de l'index) : une seule version de la règle.
 */

const COUNTRY_WIDE = /country|pays|centro[iï]de|centre du pays/i;

/** Le point se présente-t-il comme une couverture de pays entier ? */
export function isCountryCoveragePoint(point = {}) {
  if (point.granularity === 'country' || point.levelLabel === 'Pays') return true;
  return COUNTRY_WIDE.test(
    String(point.positionBasis || point.meta || point.granularity || ''),
  );
}

/**
 * La raison du refus, ou `null` quand le relevé est acceptable.
 *
 * @param {object} payload relevé d'atlas ou relevé publié
 * @returns {string|null}
 */
export function singleCountryPointRefusal(payload = {}) {
  const points = Array.isArray(payload.points) ? payload.points : [];
  if (points.length !== 1) return null;
  const point = points[0] || {};
  if (!isCountryCoveragePoint(point)) return null;
  const census = payload.census || null;
  const declaredFallback = census?.fallback === true;
  const declaredCoverage = Boolean(payload.coverage?.reason);
  if (declaredFallback || declaredCoverage) return null;
  const basis = point.positionBasis || point.granularity || point.meta || 'sans base';
  return `un seul point pour le pays entier (${basis}), sans repli déclaré : ${point.title || payload.label || payload.id || 'source'}`;
}

/**
 * Une seule fenêtre géographique pour tout le pipeline.
 *
 * Le même test vivait six fois : `services/shared/ckan.js`, la lecture ATLAS de
 * `atlas/runtime.mjs`, les filtres de `places.mjs`, `defibrillators.mjs`,
 * `indicators.mjs` et le passage MCP des entreprises. Toutes ces copies
 * acceptaient les bornes incluses et coupaient l'antiméridien par `west > east`.
 * Aucune n'ajoutait de marge.
 *
 * Un `bbox` absent, incomplet ou illisible ne filtre rien : la fonction rend
 * `true`. Une coordonnée non finie n'est dans aucune boîte : elle rend `false`.
 *
 * `bboxOf` lit la boîte une seule fois pour tous : paramètre d'URL, passage MCP.
 */

export function insideBbox(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < south || lat > north) return false;
  // A box that crosses the antimeridian has west > east.
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

/**
 * Lit une boîte `west,south,east,north`, en tableau ou en texte.
 *
 * Rend `null` quand la valeur manque, ne porte pas quatre nombres ou en porte
 * un illisible : l'appelant ne filtre alors rien. Le texte est découpé sur la
 * virgule, chaque partie est émondée puis convertie.
 */
export function bboxOf(value) {
  if (!value) return null;
  const parts = Array.isArray(value)
    ? value
    : String(value)
        .split(',')
        .map((part) => part.trim());
  if (parts.length !== 4) return null;
  const numbers = parts.map(Number);
  return numbers.every(Number.isFinite) ? numbers : null;
}

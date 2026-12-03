/**
 * Lecture cartographique d'une couche de l'atlas.
 *
 * Chaque point porte déjà son pays, sa zone, sa catégorie, sa source et sa
 * licence. Une coordonnée absente n'est pas dessinée ; un point issu d'un
 * polygone est signalé comme estimé et n'est jamais présenté comme publié.
 */

export function atlasLabel(point) {
  const name = point?.name || point?.label || 'Lieu';
  const place = point?.locality || point?.postcode || point?.area || null;
  const category = point?.category || null;
  if (place && category) return `${name} · ${place} · ${category}`;
  if (place) return `${name} · ${place}`;
  if (category) return `${name} · ${category}`;
  return name;
}

export function atlasCategoryCounts(points = []) {
  const categories = {};
  for (const point of points) {
    const key = point?.category || 'non classé';
    categories[key] = (categories[key] || 0) + 1;
  }
  return categories;
}

export function atlasPositionNote(point) {
  return point?.positionEstimated === true
    ? 'Position estimée (centroïde de géométrie)'
    : 'Position publiée';
}

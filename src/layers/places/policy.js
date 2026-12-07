/**
 * Lecture cartographique des lieux publics publiés par Trafford.
 *
 * Chaque thème garde sa source, son icône et sa couleur ; une catégorie
 * absente reste absente et n'est jamais remplacée par une valeur inventée.
 */
import { msg } from '../../i18n/marker.js';

export const PLACE_THEMES = Object.freeze({
  libraries: Object.freeze({
    id: 'libraries',
    label: msg('Bibliothèques'),
    icon: '▤',
    color: '#7dd3fc',
    endpoint: '/api/pipeline/libraries/points',
    source: 'Trafford Council · data.gov.uk',
  }),
  pharmacies: Object.freeze({
    id: 'pharmacies',
    label: msg('Pharmacies'),
    icon: '✚',
    color: '#a78bfa',
    endpoint: '/api/pipeline/pharmacies/points',
    source: 'Trafford Data Lab · NHSBSA',
  }),
});

export function placeTheme(id) {
  return PLACE_THEMES[id] || null;
}

export function placeLabel(point) {
  const name = point?.name || point?.label || 'Lieu';
  const place = point?.locality || point?.postcode || point?.area || null;
  const category = point?.category || null;
  if (place && category) return `${name} · ${place} · ${category}`;
  if (place) return `${name} · ${place}`;
  if (category) return `${name} · ${category}`;
  return name;
}

export function placeCategoryCounts(points = []) {
  const categories = {};
  for (const point of points) {
    const category = point?.category || 'non classé';
    categories[category] = (categories[category] || 0) + 1;
  }
  return categories;
}

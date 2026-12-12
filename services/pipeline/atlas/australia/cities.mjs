/**
 * Australie — les grandes villes (Natural Earth).
 *
 * Le paquet versionné `src/data/local_data/australia/cities.json` publie ses
 * coordonnées : aucun point n'est dérivé. La population est une estimation
 * d'agglomération, d'année variable ; elle n'est jamais présentée comme un
 * recensement.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../src/data/local_data/australia/cities.json',
);

/** Le paquet relu depuis son fichier versionné, sans copie de valeurs. */
export function readPack(file = PACK) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Une ligne du paquet, en point publié ; une coordonnée absente est écartée. */
export function cityFeatures(places = []) {
  return places
    .filter(
      (place) =>
        Number.isFinite(Number(place?.lat)) &&
        Number.isFinite(Number(place?.lon)),
    )
    .map((place) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(place.lon), Number(place.lat)],
      },
      properties: {
        name: place.name || null,
        population: Number.isFinite(Number(place.population))
          ? Number(place.population)
          : null,
        source: 'Natural Earth',
      },
    }));
}

export const LAYER = Object.freeze({
  id: 'au-cities',
  label: 'Grandes villes australiennes',
  country: 'AU',
  area: 'Australie',
  theme: 'administrations',
  icon: '●',
  color: '#38bdf8',
  portal: 'https://www.naturalearthdata.com',
  dataset:
    'Natural Earth populated places — Australie, seuil de 100 000 habitants',
  datasetUrl:
    'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/',
  resourceUrl:
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_populated_places_simple.geojson',
  licence: 'Domaine public (Natural Earth)',
  fields: {
    name: ['name'],
    street: [],
    locality: [],
    postcode: [],
    category: [],
    notes: ['population'],
  },
  maxPoints: 500,
  ttlHours: 720,
  positionBasis: 'published-point',
  note:
    'Paquet versionné src/data/local_data/australia/cities.json, écrit par scripts/build-australia-geography.mjs : coordonnées publiées ; la population est une estimation d’agglomération, pas un recensement.',
  read: async () => {
    const places = readPack().places || [];
    const features = cityFeatures(places);
    if (!features.length)
      throw new Error('aucune ville posée : le paquet ne rend aucun point');
    return {
      type: 'FeatureCollection',
      features,
      published: places.length,
      pages: 1,
      truncated: false,
    };
  },
});

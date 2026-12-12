/**
 * Australie — les États et territoires (Natural Earth admin-1).
 *
 * Le paquet versionné `src/data/local_data/australia/states.json` porte la
 * géométrie de neuf unités. L'atlas dessine des points : chaque unité est
 * posée à son point de label publié par le paquet, jamais à un centre
 * inventé, et `positionBasis` le déclare.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../src/data/local_data/australia/states.json',
);

/** Le paquet relu depuis son fichier versionné, sans copie de valeurs. */
export function readPack(file = PACK) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Une unité, en point de label ; une unité sans label est écartée. */
export function stateFeatures(units = []) {
  return units
    .filter(
      (unit) =>
        Number.isFinite(Number(unit?.label?.lat)) &&
        Number.isFinite(Number(unit?.label?.lon)),
    )
    .map((unit) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(unit.label.lon), Number(unit.label.lat)],
      },
      properties: {
        name: unit.name || null,
        code: unit.code || null,
        unit_type: unit.type || null,
        area_km2: Number.isFinite(Number(unit.areaKm2))
          ? Number(unit.areaKm2)
          : null,
        source: 'Natural Earth',
      },
    }));
}

export const LAYER = Object.freeze({
  id: 'au-states',
  label: 'États et territoires australiens',
  country: 'AU',
  area: 'Australie',
  theme: 'administrations',
  icon: '▥',
  color: '#f59e0b',
  portal: 'https://www.naturalearthdata.com',
  dataset: 'Natural Earth admin-1 — Australie, neuf unités',
  datasetUrl:
    'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/',
  resourceUrl:
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_admin_1_states_provinces.geojson',
  licence: 'Domaine public (Natural Earth)',
  fields: {
    name: ['name'],
    street: [],
    locality: [],
    postcode: [],
    category: ['unit_type'],
    notes: ['code', 'area_km2'],
  },
  maxPoints: 100,
  ttlHours: 720,
  positionBasis: 'unit-label',
  note:
    'Paquet versionné src/data/local_data/australia/states.json : neuf unités (six États, NT, ACT, baie de Jervis) ; le point est le label publié de l’unité, la superficie est calculée sur la sphère (R = 6371 km).',
  read: async () => {
    const units = readPack().units || [];
    const features = stateFeatures(units);
    if (!features.length)
      throw new Error('aucune unité posée : le paquet ne rend aucun point');
    return {
      type: 'FeatureCollection',
      features,
      published: units.length,
      pages: 1,
      truncated: false,
    };
  },
});

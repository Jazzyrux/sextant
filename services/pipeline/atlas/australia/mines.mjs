/**
 * Australie — les sites miniers et les gisements (USGS MRDS).
 *
 * Le paquet versionné `src/data/local_data/australia/mines.json` porte les
 * coordonnées publiées par le MRDS. Aucun point n'est dérivé. Le MRDS mélange
 * gisements, mines et usines : la fiche le dit, et le minerai affiché est
 * `commod1`, le premier publié.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../src/data/local_data/australia/mines.json',
);

/** Le paquet relu depuis son fichier versionné, sans copie de valeurs. */
export function readPack(file = PACK) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Une ligne du paquet, en point publié ; une coordonnée absente est écartée. */
export function mineFeatures(sites = []) {
  return sites
    .filter(
      (site) =>
        Number.isFinite(Number(site?.lat)) &&
        Number.isFinite(Number(site?.lon)),
    )
    .map((site) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(site.lon), Number(site.lat)],
      },
      properties: {
        name: site.name || null,
        commodity: site.commodity || null,
        deposit_type: site.depositType || null,
        state: site.state || null,
        source: 'USGS MRDS',
      },
    }));
}

export const LAYER = Object.freeze({
  id: 'au-mines',
  label: 'Sites miniers et gisements australiens',
  country: 'AU',
  area: 'Australie',
  theme: 'energie',
  icon: '◆',
  color: '#a855f7',
  portal: 'https://mrdata.usgs.gov',
  dataset: 'USGS Mineral Resources Data System (MRDS) — country = Australia',
  datasetUrl: 'https://mrdata.usgs.gov/mrds/',
  resourceUrl: 'https://mrdata.usgs.gov/mrds/mrds.csv',
  licence: 'Domaine public américain (USGS)',
  fields: {
    name: ['name'],
    street: [],
    locality: ['state'],
    postcode: [],
    category: ['commodity'],
    notes: ['deposit_type'],
  },
  maxPoints: 2000,
  ttlHours: 720,
  positionBasis: 'published-point',
  note:
    'Paquet versionné src/data/local_data/australia/mines.json, découpé du CSV MRDS (137 239 557 octets, sha256 écrit dans le paquet) : coordonnées publiées ; gisements, mines et usines sont mélangés par la source.',
  read: async () => {
    const sites = readPack().sites || [];
    const features = mineFeatures(sites);
    if (!features.length)
      throw new Error('aucun site posé : le paquet ne rend aucun point');
    return {
      type: 'FeatureCollection',
      features,
      published: sites.length,
      pages: 1,
      truncated: false,
    };
  },
});

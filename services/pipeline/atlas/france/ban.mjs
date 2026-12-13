/**
 * Base Adresse Nationale — la France entière, en une seule lecture.
 *
 * La BAN publie un fichier CSV par département ; cette couche les lit tous
 * (96 métropolitains et 6 d'outre-mer), sans plafond de dessin. Les points
 * vont dans le magasin compact de `banStore.mjs` : un fichier de géométrie par
 * département, servi par fenêtre, par page ou par maille de 500 m calculée sur
 * les points réels. Le snapshot de la couche ne porte que l'index — le compte,
 * les départements lus, les incidents — jamais une copie partielle des points.
 *
 * Une ligne sans coordonnée publiée est comptée, jamais posée. Un département
 * qui refuse est nommé avec sa date ; les autres continuent.
 */

import {
  BAN_DEPARTMENTS,
  banResourceUrl,
  banStoreDir,
  readBanManifest,
  queryBanPoints,
} from './banStore.mjs';

export { BAN_DEPARTMENTS, banResourceUrl, banStoreDir };

/** Les lignes d'un fichier départemental, colonne par colonne. */
export { buildBanStore } from './banStore.mjs';

export const LAYER = Object.freeze({
  id: 'fr-ban-adresses',
  label: 'Adresses de la Base Adresse Nationale',
  country: 'FR',
  area: 'France entière (102 départements)',
  theme: 'administrations',
  icon: '⌂',
  color: '#94a3b8',
  portal: 'https://adresse.data.gouv.fr',
  dataset: 'Base Adresse Nationale — adresses de tous les départements',
  datasetUrl: 'https://adresse.data.gouv.fr/data/ban/adresses/latest/',
  resourceUrl:
    'https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/adresses-976.csv.gz',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  fields: {
    name: ['nom_voie'],
    street: ['nom_voie'],
    locality: ['nom_commune'],
    postcode: ['code_postal'],
    category: ['type_position'],
    notes: ['numero', 'code_insee'],
  },
  ttlHours: 24,
  /** La couche est un magasin : elle n'a pas de tableau `points` en JSON. */
  store: true,
  note:
    'Tous les départements sont lus en entier ; aucun plafond de dessin. Le point porte la voie, la commune, le code postal et le type publiés. Une ligne sans coordonnée est comptée, jamais posée. Une agrégation par maille de 500 m est calculée sur les points réels pour les zooms larges ; les points exacts restent servis par fenêtre.',
  /**
   * L'index de la couche : ce qui a été lu, département par département.
   * Aucun point n'est recopié ici.
   */
  storeSnapshot({ dir = banStoreDir(), now = new Date() } = {}) {
    const manifest = readBanManifest(dir);
    if (!manifest)
      throw new Error('magasin BAN absent : lancer npm run ban:build');
    const count = Number(manifest.count) || 0;
    if (!(count > 0)) throw new Error('magasin BAN vide : aucune adresse lue');
    const departments = (manifest.departments || []).map((entry) => ({
      code: entry.code,
      count: Number(entry.count) || 0,
      sansCoordonnee: Number(entry.sansCoordonnee) || 0,
      streets: Number(entry.streets) || 0,
      bytes: Number(entry.bytes) || 0,
      builtAt: entry.builtAt || null,
      resourceUrl: entry.resourceUrl || banResourceUrl(entry.code),
    }));
    return {
      version: 1,
      layerId: LAYER.id,
      label: LAYER.label,
      indicator: 'addresses',
      level: 3,
      levelLabel: 'Site',
      country: 'FR',
      countryLabel: 'France',
      area: LAYER.area,
      theme: LAYER.theme,
      icon: LAYER.icon,
      color: LAYER.color,
      schema: 'layer-point/2',
      external: true,
      store: 'ban',
      count,
      lu: count,
      publie: count,
      stored: count,
      features: count + (Number(manifest.sansCoordonnee) || 0),
      withoutCoordinates: Number(manifest.sansCoordonnee) || 0,
      categories: {},
      geometryTypes: { Point: count },
      skipped: {
        'sans coordonnée publiée': Number(manifest.sansCoordonnee) || 0,
      },
      truncated: false,
      pagesLues: null,
      departments,
      failed: (manifest.failed || []).map((entry) => ({
        code: entry.code,
        error: entry.error,
        at: entry.at,
      })),
      source: LAYER.dataset,
      sourceUrl: LAYER.datasetUrl,
      resourceUrl: LAYER.resourceUrl,
      licence: LAYER.licence,
      portal: LAYER.portal,
      generatedAt: manifest.builtAt || now.toISOString(),
      points: [],
    };
  },
  /** Une fenêtre, une page ou une maille, lue dans le magasin. */
  query(options = {}) {
    return queryBanPoints({ ...options, layer: LAYER });
  },
});

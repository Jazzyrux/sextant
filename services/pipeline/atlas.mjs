/**
 * L'atlas thématique — une couche mondiale par indicateur.
 *
 * Un indicateur agrège plusieurs jeux sources, chacun portant un seul pays,
 * sa licence et son niveau administratif. Le module télécharge la géométrie
 * réelle, la convertit en points `indicator-point/1` et conserve, pour chaque
 * point, son pays, sa source, son jeu d'origine, son niveau, sa catégorie, sa
 * commune et son code postal. Ajouter un pays enrichit un indicateur existant
 * au lieu de créer une couche pays.
 *
 * Ce qu'il refuse de faire :
 *  - inventer une coordonnée : une géométrie absente ou hors bornes est
 *    comptée dans `skipped`, jamais déplacée vers (0, 0) ;
 *  - compléter un champ : un nom ou un code postal absent reste `null` ;
 *  - remplacer une source en échec : elle est nommée dans `errors`, les autres
 *    couches restent lisibles.
 *
 * Un polygone n'est pas un point : son centroïde est calculé et signalé
 * (`positionBasis: 'polygon-centroid'`, `positionEstimated: true`). Un point
 * publié garde `positionBasis: 'published-point'`.
 *
 * Le code vit sous `atlas/` : les sources (`sources.mjs`), les couches
 * (`localLayers.mjs`, `portalLayers.mjs`) et la lecture (`runtime.mjs`). Ce
 * fichier reste le chemin d'origine et réexporte la même surface publique.
 */

export { COUNTRY_LABELS } from './atlas/sources.mjs';

export {
  ATLAS_SOURCE_LAYERS,
  ATLAS_LAYERS,
  ATLAS_SOURCE_BY_ID,
  ATLAS_BY_ID,
  atlasLayer,
  atlasSourceLayer,
  pointsFromGeojson,
  businessRowsToGeojson,
  atlasStatus,
  loadSourceSnapshot,
  loadAtlasSnapshot,
  readCachedSnapshot,
  filterAtlasPoints,
  matchingAtlasPoints,
  atlasCatalog,
  atlasBreakdown,
  pointsByCountryFrom,
  countryAnalysis,
  discoverPortalPoints,
  ATLAS_CACHE_DIR,
} from './atlas/runtime.mjs';

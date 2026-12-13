/**
 * CKAN census — the exhaustive, resumable pass the atlas was missing.
 *
 * Le corps vit dans `./ckanCensus/`, une couche par fichier : le schéma de la
 * base, les deux lectures HTTP, la géographie, les ressources d'un jeu, le
 * balayage des portails, l'examen d'un jeu et l'atlas. Ce barillet garde les
 * mêmes exports, au même nom, pour les scripts et les tests.
 */
export {
  CKAN_CENSUS_SCHEMA,
  CKAN_CENSUS_DEFAULT_FILE,
  CKAN_CENSUS_DEFAULT_SURVEY,
  CKAN_CENSUS_ROWS,
  CKAN_CENSUS_MAX_BYTES,
  CKAN_CENSUS_PORTAL_BUDGET,
  CKAN_CENSUS_EXAMINE_BUDGET,
  CKAN_CENSUS_MAX_POINTS_PER_DATASET,
  CKAN_PORTAL_COUNTRY,
  CKAN_PORTAL_SOURCE,
  CKAN_PORTAL_DIALECT,
  CKAN_EXTRA_PORTALS,
  censusFile,
  openCensus,
  readSurvey,
  packageSearchUrl,
  closeCensus,
} from './ckanCensus/schema.mjs';
export { compactDataset } from './ckanCensus/sources.mjs';
export {
  datagouvDataset,
  datagouvPage,
  datagouvPageUrl,
} from './ckanCensus/datagouv.mjs';
export { fetchPortalPage } from './ckanCensus/fetchers.mjs';
export { scanCensus } from './ckanCensus/scan.mjs';
export { countryAt, countryPack, placeInText } from './ckanCensus/geography.mjs';
export {
  CKAN_SCREEN_REASON,
  examineDataset,
  examineCensus,
  probeCensusOnline,
  screenCensus,
  screenVerdict,
} from './ckanCensus/examine.mjs';
export {
  buildCensusAtlas,
  censusStatus,
  censusSample,
} from './ckanCensus/atlas.mjs';
export {
  censusReport,
  censusReportMarkdown,
  writeCensusReportMarkdown,
} from './ckanCensus/report.mjs';

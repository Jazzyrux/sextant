/**
 * L’atlas thématique — les sources : réseaux, libellés et portails.
 *
 * Les couches elles-mêmes vivent dans `localLayers.mjs` et `portalLayers.mjs`.
 * Ce module porte ce qu’elles partagent : les URL construites, les libellés de
 * pays, le rattachement des stations Basel et les sources CKAN du recensement.
 */

export const trafford = (file) =>
  `https://raw.githubusercontent.com/traffordDataLab/open_data/master/${file}`;
export const basel = (id) =>
  `https://data.bs.ch/api/explore/v2.1/catalog/datasets/${id}/exports/geojson?limit=-1`;
export const paris = (id, query = '') =>
  `https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/${id}/exports/geojson?limit=-1${query}`;

export const COUNTRY_LABELS = Object.freeze({
  WORLD: 'Monde',
  AR: 'Argentine',
  AU: 'Australie',
  BR: 'Brésil',
  CA: 'Canada',
  CH: 'Suisse',
  CL: 'Chili',
  DE: 'Allemagne',
  FR: 'France',
  GB: 'Royaume-Uni',
  HK: 'Hong Kong',
  IE: 'Irlande',
  IL: 'Israël',
  JE: 'Jersey',
  NP: 'Népal',
  NO: 'Norvège',
  PK: 'Pakistan',
  PS: 'Palestine',
  UA: 'Ukraine',
  US: 'États-Unis',
  ZA: 'Afrique du Sud',
});

/**
 * Le réseau Stadtklima Basel déborde sur Weil/Lörrach (DE) et Saint-Louis
 * (FR). Le pays de chaque station est fixé station par station d'après le
 * rattachement OSM vérifié le 28/11/2026 (Nominatim), et non d'après la
 * frontière simplifiée de Natural Earth, qui classe mal Riehen ou
 * Kleinhüningen. Une station inconnue reste en Suisse, pays du réseau.
 */
const BASEL_CLIMATE_BY_STATION = Object.freeze({
  // Allemagne (Weil am Rhein, Lörrach, Grenzach-Wyhlen)
  '0340A001': 'DE',
  '0340AD8E': 'DE',
  '0340AD73': 'DE',
  '0340996A': 'DE',
  '0340AD77': 'DE',
  '03409990': 'DE',
  '03409FEF': 'DE',
  '0340D1F7': 'DE',
  '0340018F': 'DE',
  '03409979': 'DE',
  '0340F2F3': 'DE',
  '034099A1': 'DE',
  '0340AD9B': 'DE',
  '0340AD87': 'DE',
  '034001A9': 'DE',
  // France (Saint-Louis)
  '034003AB': 'FR',
  '0340AD9E': 'FR',
});

export function baselClimateCountry(properties) {
  return BASEL_CLIMATE_BY_STATION[textOf(properties?.name_original)] || 'CH';
}

/**
 * Le registre. Chaque couche est une lecture réelle, avec ses colonnes.
 * `fields` nomme les propriétés publiées ; une colonne absente reste `null`.
 */
/**
 * Les 19 portails CKAN joignables, une source par portail, jamais une couche
 * par pays ni par jeu. Le census écrit leur snapshot local ; l'atlas les
 * agrège dans l'indicateur mondial `statistical-observations`.
 *
 * data.gouv.fr est recensé par le même census (dialecte `datagouv`, source
 * `ckan-fr`) mais n'entre pas encore dans cette liste : sa couche n'aurait
 * aucun snapshot tant qu'un recensement complet n'a pas écrit
 * `.gev/pipeline/ckan/atlas-ckan-fr.json`, et une source absente fait échouer
 * l'indicateur entier. Elle rejoint la liste quand ce snapshot existe.
 */
export const CKAN_CENSUS_PORTALS = Object.freeze([
  ['ckan-au', 'AU', 'data.gov.au', 'https://data.gov.au/data'],
  ['ckan-ca', 'CA', 'open.canada.ca', 'https://open.canada.ca/data'],
  ['ckan-uk', 'GB', 'data.gov.uk', 'https://data.gov.uk'],
  ['ckan-ua', 'UA', 'data.gov.ua', 'https://data.gov.ua'],
  ['ckan-hk', 'HK', 'data.gov.hk', 'https://data.gov.hk/en-data'],
  ['ckan-il', 'IL', 'data.gov.il', 'https://data.gov.il'],
  ['ckan-cl', 'CL', 'datos.gob.cl', 'https://datos.gob.cl'],
  ['ckan-ie', 'IE', 'data.gov.ie', 'https://data.gov.ie'],
  ['ckan-boston', 'US', 'Analyze Boston', 'https://data.boston.gov'],
  ['ckan-stavanger', 'NO', 'Åpne data Stavangerregionen', 'https://opencom.no'],
  ['ckan-tce-rs', 'BR', 'Dados Abertos TCE-RS', 'https://dados.tce.rs.gov.br'],
  ['ckan-rs', 'BR', 'Dados RS', 'https://dados.rs.gov.br'],
  ['ckan-ar', 'AR', 'Datos Argentina', 'https://datos.gob.ar'],
  ['ckan-swiss', 'CH', 'Offene Behördendaten der Schweiz', 'https://ckan.opendata.swiss'],
  ['ckan-pk', 'PK', 'Open Data Pakistan', 'https://opendata.com.pk'],
  ['ckan-belo-horizonte', 'BR', 'Dados Abertos BH', 'https://dados.pbh.gov.br'],
  ['ckan-sao-paulo', 'BR', 'Dados Abertos São Paulo', 'https://dados.prefeitura.sp.gov.br'],
  ['ckan-santa-monica', 'US', 'Santa Monica Open Data', 'https://data.santamonica.gov'],
  ['ckan-wprdc', 'US', 'Western Pennsylvania Regional Data Center', 'https://data.wprdc.org'],
]);

function ckanCensusLayer([id, country, label, portal]) {
  return {
    id,
    label: `Observations · ${label}`,
    country,
    area: label,
    theme: 'statistique',
    icon: '▦',
    color: '#94a3b8',
    portal,
    dataset: `${label} — jeux CKAN localisés`,
    datasetUrl: portal,
    snapshotFile: `.gev/pipeline/ckan/atlas-${id}.json`,
    licence: 'Licences par jeu (voir chaque point)',
    note:
      'Chaque point est une ligne ou une couverture localisée d’un jeu CKAN ; le jeu, sa licence et sa position sont conservés.',
    ttlHours: 24,
    maxPoints: 6000,
  };
}

export const CKAN_CENSUS_SOURCE_DEFS = CKAN_CENSUS_PORTALS.map(ckanCensusLayer);

export function textOf(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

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
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  ATLAS_GLOBAL_LAYERS,
  INDICATOR_BY_SOURCE,
} from '../../src/layers/atlas/indicators.js';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const DEFAULT_CACHE_DIR = path.join(ROOT, '.gev', 'pipeline', 'atlas');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline atlas';
const MAX_BYTES = 12 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

const trafford = (file) =>
  `https://raw.githubusercontent.com/traffordDataLab/open_data/master/${file}`;
const basel = (id) =>
  `https://data.bs.ch/api/explore/v2.1/catalog/datasets/${id}/exports/geojson?limit=-1`;
const paris = (id, query = '') =>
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

function baselClimateCountry(properties) {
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
 */
const CKAN_CENSUS_PORTALS = Object.freeze([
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

const CKAN_CENSUS_SOURCE_DEFS = CKAN_CENSUS_PORTALS.map(ckanCensusLayer);

const SOURCE_LAYER_DEFS = Object.freeze([
  {
    id: 'trafford-hospitals',
    label: 'Hôpitaux',
    country: 'GB',
    area: 'Trafford',
    theme: 'sante',
    icon: '✚',
    color: '#f87171',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Council — Hospitals',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('hospitals/trafford_hospitals.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['DISTNAME'],
      street: [],
      locality: ['area_name'],
      postcode: [],
      category: ['CLASSIFICA'],
      notes: ['BUILDGTHEM'],
    },
  },
  {
    id: 'trafford-fire-stations',
    label: 'Casernes de pompiers',
    country: 'GB',
    area: 'Trafford',
    theme: 'secours',
    icon: '🚒',
    color: '#fb923c',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Council — Fire Stations',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('fire_stations/trafford_fire_stations.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['DISTNAME'],
      street: [],
      locality: ['area_name'],
      postcode: [],
      category: ['CLASSIFICA'],
      notes: [],
    },
  },
  {
    id: 'trafford-gp',
    label: 'Cabinets de médecine générale',
    country: 'GB',
    area: 'Trafford',
    theme: 'sante',
    icon: '⚕',
    color: '#34d399',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — General Practices',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('general_practice/trafford_general_practices.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: [],
      notes: ['telephone'],
    },
  },
  {
    id: 'trafford-dentists',
    label: 'Dentistes',
    country: 'GB',
    area: 'Trafford',
    theme: 'sante',
    icon: '🦷',
    color: '#22d3ee',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Dentists',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('dentists/trafford_dentists.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: ['area_name'],
      postcode: ['postcode'],
      category: ['type'],
      notes: ['telephone', 'website'],
    },
  },
  {
    id: 'trafford-care-homes',
    label: 'Établissements de soins',
    country: 'GB',
    area: 'Trafford',
    theme: 'sante',
    icon: '⌂',
    color: '#c084fc',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Care Homes',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('care_homes/trafford_care_homes.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: ['type'],
      notes: ['provider', 'telephone', 'cqc_id'],
    },
  },
  {
    id: 'trafford-mental-health',
    label: 'Services de santé mentale',
    country: 'GB',
    area: 'Trafford',
    theme: 'sante',
    icon: '◎',
    color: '#a5b4fc',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Mental Health Services',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl:
      trafford('mental_health/trafford_mental_health_services.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: [],
      notes: ['description', 'telephone', 'website'],
    },
  },
  {
    id: 'trafford-schools',
    label: 'Écoles et collèges',
    country: 'GB',
    area: 'Trafford',
    theme: 'education',
    icon: '✎',
    color: '#fbbf24',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Schools and Colleges',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl:
      trafford('schools_and_colleges/trafford_schools_and_colleges.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: ['type'],
      notes: ['capacity', 'gender', 'lowest_admission_age'],
    },
    metrics: { capacity: ['capacity'] },
  },
  {
    id: 'trafford-ev-charging',
    label: 'Bornes de recharge électrique',
    country: 'GB',
    area: 'Trafford',
    theme: 'mobilite',
    icon: '⚡',
    color: '#4ade80',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Electric Vehicle Charging Locations',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl:
      trafford(
        'electric_vehicle_charging_locations/trafford_electric_vehicle_charging_locations.geojson',
      ),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: ['connection_type'],
      notes: ['operator', 'kW', 'cost'],
    },
    metrics: { kW: ['kW'], points: ['points'] },
  },
  {
    id: 'trafford-bus-stops',
    label: 'Arrêts de bus',
    country: 'GB',
    area: 'Trafford',
    theme: 'mobilite',
    icon: '🚌',
    color: '#60a5fa',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Bus Stops',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('transport/bus/stops/trafford_bus_stops.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['common_name'],
      street: ['street'],
      locality: ['area_name'],
      postcode: [],
      category: [],
      notes: ['atco_code'],
    },
  },
  {
    id: 'trafford-food-banks',
    label: 'Banques alimentaires',
    country: 'GB',
    area: 'Trafford',
    theme: 'solidarite',
    icon: '▣',
    color: '#f472b6',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Food Banks',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('food_banks/trafford_food_banks.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['Name'],
      street: ['Address'],
      locality: ['Area name'],
      postcode: ['Postcode'],
      category: [],
      notes: ['Opening times', 'Referral method', 'Contact'],
    },
  },
  {
    id: 'trafford-worship',
    label: 'Lieux de culte',
    country: 'GB',
    area: 'Trafford',
    theme: 'patrimoine',
    icon: '⌂',
    color: '#fcd34d',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Places of Worship',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('places_of_worship/trafford_places_of_worship.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['DISTNAME'],
      street: [],
      locality: ['area_name'],
      postcode: [],
      category: ['CLASSIFICA'],
      notes: ['BUILDGTHEM'],
    },
  },
  {
    id: 'trafford-sports-clubs',
    label: 'Clubs sportifs',
    country: 'GB',
    area: 'Trafford',
    theme: 'loisir',
    icon: '⚽',
    color: '#2dd4bf',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Sports Clubs',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl: trafford('sports_clubs/sports_clubs.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: ['category'],
      notes: [],
    },
  },
  {
    id: 'trafford-green-access',
    label: 'Accès aux espaces verts',
    country: 'GB',
    area: 'Trafford',
    theme: 'environnement',
    icon: '❦',
    color: '#86efac',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Data Lab — Greenspace Access Points',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/',
    resourceUrl:
      trafford('greenspaces/trafford_greenspace_access_points.geojson'),
    licence: 'OGL v3.0',
    fields: {
      name: [],
      street: [],
      locality: ['area_name'],
      postcode: [],
      category: ['access_type'],
      notes: [],
    },
  },
  {
    id: 'basel-parking',
    label: 'Parkings publics',
    country: 'CH',
    area: 'Bâle-Ville',
    theme: 'mobilite',
    icon: 'P',
    color: '#93c5fd',
    portal: 'https://data.bs.ch',
    dataset: 'Standorte der öffentlichen Parkhäuser Basel',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100044/table/?sort=title',
    resourceUrl: basel(100044),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['title'],
      street: ['address'],
      locality: [],
      postcode: [],
      category: ['lot_type'],
      notes: ['state', 'durchfahrtshoehe'],
    },
    metrics: { spots: ['total'] },
  },
  {
    id: 'basel-ev-charging',
    label: 'Bornes de recharge électrique',
    country: 'CH',
    area: 'Bâle-Ville',
    theme: 'mobilite',
    icon: '⚡',
    color: '#4ade80',
    portal: 'https://data.bs.ch',
    dataset: 'Standorte der IWB Ladestationen für Elektroautos',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100005/table/?sort=name',
    resourceUrl: basel(100005),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: ['art'],
      notes: ['beschreibung'],
    },
  },
  {
    id: 'basel-waste',
    label: 'Dépôts sauvages',
    country: 'CH',
    area: 'Bâle-Ville',
    theme: 'environnement',
    icon: '◍',
    color: '#a3a3a3',
    portal: 'https://data.bs.ch',
    dataset: 'Wilde Abfall-Deponien',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100070/table/?sort=-bearbeitungszeit_meldung',
    resourceUrl: basel(100070),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['abfallkategorie'],
      street: [],
      locality: ['gemeinde_name'],
      postcode: [],
      category: ['bez_name'],
      notes: ['wov_name', 'bearbeitungszeit_meldung'],
    },
    ttlHours: 6,
    maxPoints: 50_000,
  },
  {
    id: 'basel-graffiti',
    label: 'Graffitis',
    country: 'CH',
    area: 'Bâle-Ville',
    theme: 'environnement',
    icon: '✕',
    color: '#f0abfc',
    portal: 'https://data.bs.ch',
    dataset: 'Sprayereien',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100389/table/?sort=-erfassungszeit',
    resourceUrl: basel(100389),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['spray_typ'],
      street: [],
      locality: ['bez_name'],
      postcode: ['plz'],
      category: ['spray_typ'],
      notes: ['erfassungszeit'],
    },
    ttlHours: 6,
    maxPoints: 50_000,
  },
  {
    id: 'basel-climate',
    label: 'Stations microclimat',
    country: 'CH',
    area: 'Bâle-Ville',
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    portal: 'https://data.bs.ch',
    dataset: 'Standorte Messstationen Smart Climate Luftklima',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100082/table/?sort=name_original',
    resourceUrl: basel(100082),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['name_custom'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['name_original', 'dates_max_date'],
    },
    countryFor: baselClimateCountry,
    keepOnlyOwnCountry: true,
    note: 'Réseau Stadtklima Basel : seules les stations situées en Suisse sont publiées ici.',
  },
  {
    id: 'basel-climate-de',
    label: 'Stations microclimat (Allemagne)',
    country: 'DE',
    area: 'Weil am Rhein / Lörrach',
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    portal: 'https://data.bs.ch',
    dataset: 'Standorte Messstationen Smart Climate Luftklima',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100082/table/?sort=name_original',
    resourceUrl: basel(100082),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['name_custom'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['name_original', 'dates_max_date'],
    },
    countryFor: baselClimateCountry,
    keepOnlyOwnCountry: true,
    note: 'Stations du réseau Stadtklima Basel situées en Allemagne (Weil am Rhein, Lörrach, Grenzach-Wyhlen).',
  },
  {
    id: 'basel-climate-fr',
    label: 'Stations microclimat (France)',
    country: 'FR',
    area: 'Saint-Louis',
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    portal: 'https://data.bs.ch',
    dataset: 'Standorte Messstationen Smart Climate Luftklima',
    datasetUrl:
      'https://data.bs.ch/explore/dataset/100082/table/?sort=name_original',
    resourceUrl: basel(100082),
    licence: 'OGD Basel-Stadt',
    fields: {
      name: ['name_custom'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['name_original', 'dates_max_date'],
    },
    countryFor: baselClimateCountry,
    keepOnlyOwnCountry: true,
    note: 'Stations du réseau Stadtklima Basel situées en France (Saint-Louis).',
  },
  {
    id: 'hk-gpa-properties',
    label: 'Propriétés publiques gérées par GPA',
    country: 'HK',
    area: 'Hong Kong',
    theme: 'immobilier_public',
    icon: '▤',
    color: '#fca5a5',
    portal: 'https://data.gov.hk',
    dataset: 'Properties managed by Government Property Agency',
    datasetUrl: 'https://data.gov.hk/en-data/dataset/hk-gpa-psi',
    resourceUrl: 'https://www.gpa.gov.hk/doc/psi/ds/psi-m-pmajub-cs.geojson',
    licence: 'Données ouvertes du gouvernement de Hong Kong',
    fields: {
      name: ['en_name'],
      street: ['en_address'],
      locality: ['en_region'],
      postcode: [],
      category: [],
      notes: ['contract_expiry', 'contract_number', 'year_awarded'],
    },
  },
  {
    id: 'hk-surplus-accommodation',
    label: 'Locaux publics excédentaires',
    country: 'HK',
    area: 'Hong Kong',
    theme: 'immobilier_public',
    icon: '▥',
    color: '#fda4af',
    portal: 'https://data.gov.hk',
    dataset: 'Surplus Government Accommodation Available for Leasing',
    datasetUrl: 'https://data.gov.hk/en-data/dataset/hk-gpa-psi',
    resourceUrl: 'https://www.gpa.gov.hk/doc/psi/ds/psi-d-sgaal-cs.geojson',
    licence: 'Données ouvertes du gouvernement de Hong Kong',
    fields: {
      name: ['en_name'],
      street: ['en_address'],
      locality: ['en_district'],
      postcode: [],
      category: [],
      notes: [],
    },
  },
  /* ---- Deuxième vague : chaque pays joignable qui rend des points ---- */
  {
    id: 'au-kingston-bins',
    label: 'Points de collecte des déchets',
    country: 'AU',
    area: 'Kingston (VIC)',
    theme: 'dechets',
    icon: '◍',
    color: '#94a3b8',
    portal: 'https://data.gov.au',
    dataset: 'Kingston City Council Public Bins',
    datasetUrl:
      'https://data.gov.au/data/dataset/kingston-city-council-public-bins',
    resourceUrl:
      'https://data.gov.au/data/dataset/7d041990-5658-43b2-8f60-1dcc280de87c/resource/ebe81e8f-f014-4ba7-8eba-e9818b3ef493/download/kingston-city-council-public-bins.json',
    licence: 'CC BY 3.0 AU',
    fields: {
      name: [],
      street: [],
      locality: [],
      postcode: [],
      category: ['Collection Type'],
      notes: ['ToolTip'],
    },
  },
  {
    id: 'au-kingston-planning',
    label: "Demandes d'urbanisme",
    country: 'AU',
    area: 'Kingston (VIC)',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://data.gov.au',
    dataset: 'Kingston City Council Active Planning Applications',
    datasetUrl:
      'https://data.gov.au/data/dataset/kingston-city-council-active-planning-applications',
    resourceUrl:
      'https://data.gov.au/data/dataset/cd2ee0c6-c72e-4db2-9f8f-4b3bfe206ec4/resource/045fa3b5-25c3-4938-9cbf-1d0866e01a28/download/kingston-city-council-active-planning-applications.json',
    resourceUrls: [
      'https://data.gov.au/data/dataset/cd2ee0c6-c72e-4db2-9f8f-4b3bfe206ec4/resource/045fa3b5-25c3-4938-9cbf-1d0866e01a28/download/kingston-city-council-active-planning-applications.json',
      'https://data.gov.au/data/dataset/65f95fa4-fa35-4cd1-9bbd-15c7909ece27/resource/0881f5d8-dc75-43b1-8c0d-14297f10523e/download/kingston-city-council-advertised-planning-applications.json',
    ],
    licence: 'CC BY 3.0 AU',
    fields: {
      name: ['Application Number'],
      street: ['Address'],
      locality: [],
      postcode: [],
      category: ['Type'],
      notes: ['Application Status', 'Application Year'],
    },
    note:
      'Les demandes actives et annoncées partagent cette couche unique ; le statut (Application Status) les distingue.',
  },
  {
    id: 'au-wimmera-water',
    label: "Qualité de l'eau",
    country: 'AU',
    area: 'Wimmera (VIC)',
    theme: 'eau',
    icon: '≈',
    color: '#38bdf8',
    portal: 'https://data.gov.au',
    dataset: 'Wimmera CMA Water Quality Assessments',
    datasetUrl:
      'https://data.gov.au/data/dataset/wimmera-cma-water-quality-assessments',
    resourceUrl:
      'https://data.gov.au/data/dataset/9b6d719a-5f73-4c7e-b2c8-c13acbbac4b3/resource/e5820974-9196-4388-ae7d-879ca9b8f339/download/waterrunsites.json',
    licence: 'CC BY 3.0 AU',
    fields: {
      name: ['site'],
      street: [],
      locality: [],
      postcode: [],
      category: ['type'],
      notes: ['datarange', 'active'],
    },
  },
  {
    id: 'ca-artm-equipment',
    label: 'Équipements métropolitains',
    country: 'CA',
    area: 'Québec (ARTM)',
    theme: 'mobilite',
    icon: '🚇',
    color: '#60a5fa',
    portal: 'https://www.donneesquebec.ca',
    dataset: 'ARTM — Metropolitan equipment',
    datasetUrl:
      'https://www.donneesquebec.ca/recherche/dataset/artm-equipements-metropolitains',
    resourceUrl:
      'https://www.donneesquebec.ca/recherche/dataset/6ade5ad9-ca3a-4d78-bbcf-2935b4a6b4e1/resource/8f53754c-5d8c-4664-954b-72c6bce5306d/download/artm-equip-metropolitains.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['nom'],
      street: [],
      locality: [],
      postcode: [],
      category: ['equip'],
      notes: ['terminus', 'stationnement', 'metro'],
    },
  },
  {
    id: 'ie-dlr-bike-parking',
    label: 'Stationnements vélo',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'mobilite',
    icon: '🚲',
    color: '#60a5fa',
    portal: 'https://data.gov.ie',
    dataset: 'Bicycle Parking Stands DLR',
    datasetUrl: 'https://data.smartdublin.ie/dataset/dlr-bicycle-parking-stands',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/96e08b9b-55b8-4774-9c14-e805183ca623/resource/37c53f3a-30e1-420d-ad31-48eded65870d/download/dlrcycleparking.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: [],
      street: [],
      locality: [],
      postcode: [],
      category: ['covered'],
      notes: ['owner', 'Maintenanc', 'CargoBikeP'],
    },
    metrics: { stands: ['nostands'] },
  },
  {
    id: 'ie-dlr-speed-signs',
    label: 'Panneaux de limitation de vitesse',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'mobilite',
    icon: '⛨',
    color: '#fb923c',
    portal: 'https://data.gov.ie',
    dataset: 'Speed Signs DLR',
    datasetUrl: 'https://data.smartdublin.ie/dataset/dlr-speed-signs',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/e04b7646-c4bb-4104-a9b6-8969f1b50fdc/resource/1ff4065e-36b1-428c-a7fa-71b3e0ac9591/download/dlr_speed_signs_standard.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: [],
      street: [],
      locality: [],
      postcode: [],
      category: ['Limit_A'],
      notes: ['Status', 'Repeater', 'Mounting'],
    },
    metrics: { limit: ['Limit_A'] },
  },
  {
    id: 'ie-dlr-libraries',
    label: 'Bibliothèques',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'culture',
    icon: '▤',
    color: '#f0abfc',
    portal: 'https://data.gov.ie',
    dataset: 'Libraries DLR',
    datasetUrl: 'https://data.smartdublin.ie/dataset/dlr-libraries',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/a6d9b80d-563d-4bc7-b2db-dae2c57ba361/resource/65a50300-8d9b-4b34-bcdb-bffbfa72a082/download/librarylocationsdlr.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['Name'],
      street: ['ADDR_LINE1', 'ADDR_LINE_'],
      locality: [],
      postcode: ['EIRCODE'],
      category: ['ORGANISATI'],
      notes: ['TELEPHONE', 'EMAIL'],
    },
  },
  {
    id: 'ie-dlr-arts-venues',
    label: 'Lieux culturels',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'culture',
    icon: '✦',
    color: '#f0abfc',
    portal: 'https://data.gov.ie',
    dataset: 'Arts Venues DLR',
    datasetUrl: 'https://data.smartdublin.ie/dataset/dlr-arts-venues',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/18a436df-4d3d-4cca-b525-e08556a969f4/resource/dc47f606-1695-4f9a-a22c-93911b1fe065/download/dlr_-artsvenues.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['Name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['FID'],
    },
  },
  {
    id: 'ie-dlr-unfinished-housing',
    label: 'Logements inachevés',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://data.gov.ie',
    dataset: 'DLR Unfinished Housing',
    datasetUrl: 'https://data.smartdublin.ie/dataset/dlr-unfinished-housing',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/0fd4d7e5-b670-40de-93c0-2c3f062a5fc1/resource/c2d02ed2-2e72-4369-95f7-6665626a8cd3/download/dlr_unfinished_housing_2011.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['Development'],
      street: ['Address1', 'Address2'],
      locality: ['County'],
      postcode: [],
      category: ['CategoryNo'],
      notes: ['DRef', 'StatusVacant_Hs'],
    },
    metrics: { units: ['TypeTotal'], vacant: ['StatusVacant_Hs'] },
  },
  {
    id: 'no-rogaland-bike-share',
    label: 'Vélos en libre-service',
    country: 'NO',
    area: 'Rogaland',
    theme: 'mobilite',
    icon: '🚲',
    color: '#60a5fa',
    portal: 'https://opencom.no',
    dataset: 'Bysykler Rogaland',
    datasetUrl: 'https://opencom.no/dataset/bysykler-rogaland',
    resourceUrl:
      'https://opencom.no/dataset/3e1b1ea2-1155-4058-8f92-8cbc9f547e72/resource/8d15aac9-ba1b-48c0-8b37-44fad6c74064/download/citybikesstvg_entur.geojson',
    licence: 'NLOD',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['station_id', 'is_renting', 'last_reported'],
    },
    metrics: { capacity: ['capacity'], available: ['num_vehicles_available'] },
  },
  {
    id: 'no-stavanger-underground-bins',
    label: 'Conteneurs enterrés',
    country: 'NO',
    area: 'Stavanger',
    theme: 'dechets',
    icon: '◍',
    color: '#94a3b8',
    portal: 'https://opencom.no',
    dataset: 'Nedgravde containere',
    datasetUrl: 'https://opencom.no/dataset/nedgravde-containere',
    resourceUrl:
      'https://opencom.no/dataset/8c10f9c2-d0f1-4ef6-91ac-9094acfe55f7/resource/482a4fdd-13c1-4289-9c69-2174f40d15c3/download/ren_nedgravde-containere.geojson',
    licence: 'NLOD',
    fields: {
      name: ['ADDRESS'],
      street: [],
      locality: [],
      postcode: [],
      category: ['FRACTION'],
      notes: ['CONTAINERNUMBER', 'TEMPERATURE', 'DATE'],
    },
    metrics: { fill: ['FILLHEIGHT'] },
  },
  {
    id: 'no-stavanger-outdoor-access',
    label: 'Accès à la nature',
    country: 'NO',
    area: 'Stavanger',
    theme: 'environnement',
    icon: '❦',
    color: '#86efac',
    portal: 'https://opencom.no',
    dataset: 'Innfallsporter til friluftsliv i Stavanger',
    datasetUrl: 'https://opencom.no/dataset/innfallsporter-til-friluftsliv',
    resourceUrl:
      'https://opencom.no/dataset/0847deaa-df53-4187-82c4-7b7e25f74d7a/resource/706482eb-3d2a-4def-8917-a76f541ec19a/download/innfallsporter.json',
    licence: 'NLOD',
    fields: {
      name: ['MERKNAD'],
      street: [],
      locality: ['KOMM'],
      postcode: [],
      category: ['KATEGORINR'],
      notes: ['BETJENER_OMRADE', 'ÅR'],
    },
  },
  {
    id: 'ua-chernivtsi-advertising',
    label: 'Supports publicitaires',
    country: 'UA',
    area: 'Tchernivtsi',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://data.gov.ua',
    dataset:
      'Інформація про рекламні засоби Чернівецької міської територіальної громади',
    datasetUrl:
      'https://data.gov.ua/dataset/bec4a15a-786a-48de-b16e-766864e8ae71',
    resourceUrl:
      'https://data.gov.ua/dataset/bec4a15a-786a-48de-b16e-766864e8ae71/resource/e477aa64-698a-4280-84f1-bb32ff7f5a6a/download/adv_obj_geojson_2020-10-13.geojson',
    licence: 'Creative Commons Attribution 4.0',
    fields: {
      name: ['location_adv'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['ao_id', 'balancer'],
    },
    metrics: { area: ['area_actual'], squares: ['squares_num'] },
  },
  {
    id: 'us-boston-park-entrances',
    label: 'Entrées de parc sans marches',
    country: 'US',
    area: 'Boston (MA)',
    theme: 'accessibilite',
    icon: '♿',
    color: '#a78bfa',
    portal: 'https://data.boston.gov',
    dataset: 'BPRD Stair Free Park Entrances',
    datasetUrl:
      'https://data.boston.gov/dataset/bprd-stair-free-park-entrances',
    resourceUrl:
      'https://data.boston.gov/dataset/f1f987bc-5df6-4a86-adfc-1f84e56da13c/resource/52d328a1-fd4f-463f-b02a-6069eb2d9a8a/download/bprd_stair_free_park_entrances.geojson',
    licence: 'Open Data Policy — Boston',
    fields: {
      name: ['park_name'],
      street: ['address_for_gps'],
      locality: [],
      postcode: [],
      category: ['best_entrance'],
      notes: ['OBJECTID'],
    },
  },
  {
    id: 'gb-petrol-stations',
    label: 'Stations-service',
    country: 'GB',
    area: 'Wigan',
    theme: 'energie',
    icon: '⛽',
    color: '#facc15',
    portal: 'https://data.gov.uk',
    dataset: 'Petrol Filling Stations — Wigan Council',
    datasetUrl: 'https://opendata.wigan.gov.uk',
    resourceUrl:
      'https://opendata.wigan.gov.uk/api/download/v1/items/ebdfd34d1ca944b5b1a151769ec91d98/geojson?layers=0',
    licence: 'OGL v3.0',
    fields: {
      name: ['COMPANY_NAME'],
      street: ['SITE_ADDRE'],
      locality: [],
      postcode: [],
      category: ['ACTIVITY_TYPE'],
      notes: ['PERMIT_REF', 'STATUS'],
    },
  },
  {
    id: 'ar-local-governments',
    label: 'Gouvernements locaux',
    country: 'AR',
    area: 'Argentine',
    theme: 'administrations',
    icon: '▥',
    color: '#c084fc',
    portal: 'https://datos.gob.ar',
    dataset: 'REFEGLO — Registro Federal de Gobiernos Locales',
    datasetUrl:
      'https://datos.gob.ar/dataset/otros-refeglo-registro-federal-gobiernos-locales',
    resourceUrl:
      'https://infra.datos.gob.ar/catalog/otros/dataset/14/distribution/14.1/download/refeglo.geojson',
    licence: 'Licence ouverte — données ouvertes Argentine',
    fields: {
      name: ['nam'],
      street: [],
      locality: ['nam_prov'],
      postcode: [],
      category: [],
      notes: ['cod_prov', 'objeto'],
    },
  },
  {
    id: 'br-belo-horizonte-urban-projects',
    label: 'Projets urbains (EIV)',
    country: 'BR',
    area: 'Belo Horizonte',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://ckan.pbh.gov.br',
    dataset:
      'PBH — Estudo de Impacto de Vizinhança (publié sous « Teste de Publicacao Genso »)',
    datasetUrl:
      'https://ckan.pbh.gov.br/dataset/teste-de-publicacao-genso',
    resourceUrl:
      'https://ckan.pbh.gov.br/dataset/c8bbe3df-7ac3-4367-a1fe-1d191b2eb163/resource/2980750a-e0e0-4809-b72f-ff86a9dabc54/download/output.json',
    licence: 'Licence ouverte — Prefeitura de Belo Horizonte',
    fields: {
      name: ['empreendimento'],
      street: ['endereco'],
      locality: ['regional'],
      postcode: [],
      category: ['enquadramento'],
      notes: ['num_protocolo', 'num_processo', 'num_olei'],
    },
    note:
      'Le jeu est publié sous un titre de test par la mairie ; chaque point porte une adresse et un numéro de protocole réels, et le centroïde de la parcelle est signalé comme estimé.',
    maxPoints: 2000,
  },
  /* ---- Troisième vague : toutes les autres ressources ponctuelles de
     l'inventaire de découverte. Les zones sans géométrie ponctuelle sont
     publiées à leur centroïde, signalé comme estimé. ---- */
  {
    id: 'ca-artm-sectors',
    label: "Secteurs municipaux de l'enquête OD 2013",
    country: 'CA',
    area: 'Québec (ARTM)',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://www.donneesquebec.ca',
    dataset: 'ARTM — Municipal sectors of the OD 2013 survey',
    datasetUrl:
      'https://www.donneesquebec.ca/recherche/dataset/b57cdeb1-98e7-4db7-bb84-32530f0367eb',
    resourceUrl:
      'https://www.donneesquebec.ca/recherche/dataset/b57cdeb1-98e7-4db7-bb84-32530f0367eb/resource/95ab084b-727e-4322-9433-0fed7baa690d/download/artm-sm-od13.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['SM13_nom'],
      street: [],
      locality: ['RA'],
      postcode: [],
      category: [],
      notes: ['SM13'],
    },
    note: 'Secteurs publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'ca-bc-air-zones',
    label: 'Zones de qualité de l’air',
    country: 'CA',
    area: 'Colombie-Britannique',
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    portal: 'https://catalogue.data.gov.bc.ca',
    dataset: 'British Columbia Air Zones',
    datasetUrl:
      'https://catalogue.data.gov.bc.ca/dataset/bc-air-zones',
    resourceUrl:
      'https://catalogue.data.gov.bc.ca/dataset/e8eeefc4-2826-47bc-8430-85703d328516/resource/c495d082-b586-4df0-9e06-bd6b66a8acd9/download/bcairzones.geojson',
    licence: 'Open Government Licence — British Columbia',
    fields: {
      name: ['Airzone'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: [],
    },
    note: 'Zones publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'gb-carbon-storage-licences',
    label: 'Licences de stockage carbone',
    country: 'GB',
    area: 'Royaume-Uni',
    theme: 'energie',
    icon: '⚡',
    color: '#facc15',
    portal: 'https://opendata-ukcs-transition.hub.arcgis.com',
    dataset: 'UKCS Carbon Storage Licences (WGS84)',
    datasetUrl:
      'https://opendata-ukcs-transition.hub.arcgis.com',
    resourceUrl:
      'https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/ae0b0c44c6214112a0612ee66cf493dc/geojson?layers=0',
    licence: 'OGL v3.0',
    fields: {
      name: ['LICNAME', 'SUBAREANAM'],
      street: [],
      locality: ['LOCATION'],
      postcode: [],
      category: ['LICTYPE'],
      notes: ['LICSTATUS', 'LICREF'],
    },
    note: 'Zones de stockage carbone publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'gb-onshore-petroleum-licences',
    label: 'Licences pétrolières onshore',
    country: 'GB',
    area: 'Royaume-Uni',
    theme: 'energie',
    icon: '⚡',
    color: '#facc15',
    portal: 'https://opendata-ukcs-transition.hub.arcgis.com',
    dataset: 'UKCS Onshore Petroleum Licences (WGS84)',
    datasetUrl:
      'https://opendata-ukcs-transition.hub.arcgis.com',
    resourceUrl:
      'https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/37f9460e590c4aa6bf8c357bdbfd29a2/geojson?layers=0',
    licence: 'OGL v3.0',
    fields: {
      name: ['LICNAME', 'SUBAREANAM'],
      street: [],
      locality: ['LOCATION'],
      postcode: [],
      category: ['LICTYPE'],
      notes: ['LICSTATUS', 'LICREF'],
    },
    note: 'Zones pétrolières onshore publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'ua-lutsk-shouters',
    label: 'Cliqueurs de Loutsk',
    country: 'UA',
    area: 'Loutsk',
    theme: 'culture',
    icon: '✦',
    color: '#f0abfc',
    portal: 'https://data.lutskrada.gov.ua',
    dataset: 'Луцькі кликуни',
    datasetUrl:
      'https://data.lutskrada.gov.ua/dataset/eeb79bc2-9f23-4b87-8fb4-25f6d60786c5',
    resourceUrl:
      'https://data.lutskrada.gov.ua/dataset/eeb79bc2-9f23-4b87-8fb4-25f6d60786c5/resource/8fe4de8c-4cd7-46d2-92ec-9d9791237535/download/lutsk-shouters.geojson',
    licence: 'Données ouvertes ukrainiennes',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['description'],
    },
  },
  {
    id: 'hk-domestic-properties',
    label: 'Logements publics à louer',
    country: 'HK',
    area: 'Hong Kong',
    theme: 'immobilier_public',
    icon: '⌂',
    color: '#fda4af',
    portal: 'https://data.gov.hk',
    dataset:
      'Domestic Properties Available for Leasing under the purview of GPA',
    datasetUrl: 'https://data.gov.hk/en-data/dataset/hk-gpa-psi',
    resourceUrl: 'https://www.gpa.gov.hk/doc/psi/ds/psi-d-dpal-cs.geojson',
    licence: 'Données ouvertes du gouvernement de Hong Kong',
    fields: {
      name: ['en_name'],
      street: ['en_address'],
      locality: ['en_district'],
      postcode: [],
      category: [],
      notes: ['en_monthly_rent', 'number_of_bedrooms', 'year_built'],
    },
  },
  {
    id: 'hk-roadworks',
    label: 'Travaux routiers',
    country: 'HK',
    area: 'Hong Kong',
    theme: 'mobilite',
    icon: '⚠',
    color: '#fbbf24',
    portal: 'https://data.gov.hk',
    dataset: 'Roadworks location data',
    datasetUrl: 'https://data.gov.hk/en-data/dataset/hk-td-roadworks',
    resourceUrl:
      'https://resource.data.one.gov.hk/td/roadworks-location/get_all_the_roadworks.geojson',
    licence: 'Données ouvertes du gouvernement de Hong Kong',
    fields: {
      name: ['roadname'],
      street: ['locdesc'],
      locality: ['district'],
      postcode: [],
      category: ['workstype'],
      notes: ['starttime', 'endtime', 'worksstatus'],
    },
    ttlHours: 1,
    note: 'Instantané d’un flux de travaux en cours ; il change à chaque lecture.',
  },
  {
    id: 'ie-dlr-bike-maintenance',
    label: 'Stations de réparation vélo',
    country: 'IE',
    area: 'Dún Laoghaire–Rathdown',
    theme: 'mobilite',
    icon: '🔧',
    color: '#60a5fa',
    portal: 'https://data.gov.ie',
    dataset: 'Bicycle Maintenance Stands DLR',
    datasetUrl:
      'https://data.smartdublin.ie/dataset/dlr-bicycle-maintenance-stands',
    resourceUrl:
      'https://data.smartdublin.ie/dataset/306befcf-e8df-42bb-a380-132aa967ed70/resource/a24259ef-d6ef-4eb7-8388-992ee3396897/download/dlrcyclemaintenance.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: [],
      street: [],
      locality: [],
      postcode: [],
      category: ['covered'],
      notes: ['owner', 'nostands'],
    },
    metrics: { stands: ['nostands'] },
  },
  {
    id: 'ie-wicklow-geosites',
    label: 'Sites géologiques du Wicklow',
    country: 'IE',
    area: 'Comté de Wicklow',
    theme: 'patrimoine',
    icon: '◆',
    color: '#a78bfa',
    portal: 'https://data.gov.ie',
    dataset: 'Wicklow County Geological Sites CDP 2016–2022',
    datasetUrl:
      'https://data.gov.ie/dataset/wicklow-county-geological-sites-cdp2016-2022',
    resourceUrl:
      'https://opendata.arcgis.com/datasets/abadee8238c347fa81915474dcc98274_0.geojson',
    licence: 'CC BY 4.0',
    fields: {
      name: ['Site_Name'],
      street: [],
      locality: ['County'],
      postcode: [],
      category: ['IGH_Primar'],
      notes: ['Site_Code', 'Designatio'],
    },
    note: 'Sites publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'us-boston-population-city',
    label: 'Population municipale',
    country: 'US',
    area: 'Boston (MA)',
    theme: 'administrations',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://data.boston.gov',
    dataset: 'Boston Population Estimates 2025 — City',
    datasetUrl:
      'https://data.boston.gov/dataset/2025-boston-population-estimates-city-level',
    resourceUrl:
      'https://data.boston.gov/dataset/3672c48a-8b0c-4a2d-9e83-3b64a22c174e/resource/76ba85c1-5202-46fc-ad5c-9b65448d0199/download/boston_population_estimates_2025_city_level.geojson',
    licence: 'Open Data Policy — Boston',
    fields: {
      name: ['city'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['year'],
    },
    metrics: {
      population: ['population_b01001_001e'],
      area_sqmi: ['land_area_in_sq_miles'],
    },
    note: 'Ville publiée à son centroïde, signalé comme estimé.',
  },
  {
    id: 'us-boston-population-tracts',
    label: 'Population par secteur de recensement',
    country: 'US',
    area: 'Boston (MA)',
    theme: 'administrations',
    icon: '▥',
    color: '#fbbf24',
    portal: 'https://data.boston.gov',
    dataset: 'Boston Population Estimates 2025 — Census tracts',
    datasetUrl:
      'https://data.boston.gov/dataset/2025-boston-population-estimates-census-tract-level',
    resourceUrl:
      'https://data.boston.gov/dataset/1a0349b9-22ee-470c-ad7d-a15714ca04a0/resource/a8214385-2ed1-4a26-a05b-47ee2d4a4335/download/boston_population_estimates_2025_census_tract_level.geojson',
    licence: 'Open Data Policy — Boston',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['geoid20', 'year'],
    },
    metrics: {
      population: ['population_b01001_001e'],
      area_sqmi: ['arealand_sqmi'],
    },
    note: 'Secteurs de recensement publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'us-boston-population-neighborhoods',
    label: 'Population par quartier',
    country: 'US',
    area: 'Boston (MA)',
    theme: 'administrations',
    icon: '⌂',
    color: '#fbbf24',
    portal: 'https://data.boston.gov',
    dataset: 'Boston Population Estimates 2025 — Neighborhoods',
    datasetUrl:
      'https://data.boston.gov/dataset/2025-boston-population-estimates-neighborhood-level',
    resourceUrl:
      'https://data.boston.gov/dataset/d2ece0af-e0ad-42e4-b280-bd0aa1561ed0/resource/faf18a44-8ba1-4d2b-b5c1-2ec1ebe0142d/download/boston_population_estimates_2025_neighborhood_level.geojson',
    licence: 'Open Data Policy — Boston',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['year'],
    },
    metrics: {
      population: ['population_b01001_001e'],
      area_sqmi: ['arealand_sqmi'],
    },
    note: 'Quartiers publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'us-boston-accessible-parks',
    label: 'Parcs accessibles',
    country: 'US',
    area: 'Boston (MA)',
    theme: 'accessibilite',
    icon: '♿',
    color: '#a78bfa',
    portal: 'https://data.boston.gov',
    dataset: 'BPRD Accessible Park Details Augmented',
    datasetUrl:
      'https://data.boston.gov/dataset/bprd-accessible-park-details-augmented',
    resourceUrl:
      'https://data.boston.gov/dataset/a2094f7e-3330-4c9e-9f32-2d8e20c1af21/resource/7b1cfe67-68be-40a3-96a6-cf9d86fbc866/download/bprd_accessible_park_details_augmented.geojson',
    licence: 'Open Data Policy — Boston',
    fields: {
      name: ['park_name'],
      street: ['park_address'],
      locality: ['neighborhood'],
      postcode: [],
      category: ['status'],
      notes: ['stair_free', 'bathroom', 'playground_surface'],
    },
    note: 'Parcs publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'no-stavanger-bathing',
    label: 'Températures de baignade',
    country: 'NO',
    area: 'Stavanger',
    theme: 'environnement',
    icon: '≈',
    color: '#38bdf8',
    portal: 'https://opencom.no',
    dataset: 'Badetemperaturer Stavanger levert av Yr',
    datasetUrl:
      'https://opencom.no/dataset/badetemperaturer-stavanger-levert-av-yr',
    resourceUrl:
      'https://opencom.no/dataset/55baed04-96f3-46ef-b74a-81de2f3f24dd/resource/32a58947-11b4-4c61-b935-c07422c795bf/download/badetemperaturerstavanger.geojson',
    licence: 'NLOD — données ouvertes norvégiennes',
    fields: {
      name: ['locationName'],
      street: [],
      locality: ['municipality'],
      postcode: [],
      category: [],
      notes: ['county', 'time'],
    },
    metrics: { temperature: ['temperature'] },
    ttlHours: 1,
    note: 'Instantané d’un flux de températures ; il change à chaque lecture.',
  },
  {
    id: 'no-stavanger-resident-parking',
    label: 'Stationnement résidentiel',
    country: 'NO',
    area: 'Stavanger',
    theme: 'mobilite',
    icon: 'Ⓟ',
    color: '#60a5fa',
    portal: 'https://opencom.no',
    dataset: 'Boligsoneparkering i Stavanger',
    datasetUrl:
      'https://opencom.no/dataset/boligsoneparkering-i-stavanger',
    resourceUrl:
      'https://opencom.no/dataset/52d0d63e-d26c-43b9-91e2-13b3b2a96c89/resource/591066cb-b056-4525-ae93-b54dffde9530/download/boligsoneparkering.json',
    licence: 'NLOD — données ouvertes norvégiennes',
    fields: {
      name: [],
      street: [],
      locality: [],
      postcode: [],
      category: ['Objektype'],
      notes: [],
    },
    note:
      'Zones publiées à leur centroïde et tracés à leur milieu, signalés comme estimés ; la géométrie source est surfacique ou linéaire, pas ponctuelle.',
  },
  {
    id: 'no-stavanger-postal-areas',
    label: 'Zones postales',
    country: 'NO',
    area: 'Stavanger',
    theme: 'administrations',
    icon: '▥',
    color: '#c084fc',
    portal: 'https://opencom.no',
    dataset: 'Postnummerområder Stavanger',
    datasetUrl:
      'https://opencom.no/dataset/postnummeromrader-stavanger',
    resourceUrl:
      'https://opencom.no/dataset/c3e37611-19b2-4507-b537-654365ab15b8/resource/c9f29b38-d24d-4eeb-8e07-ea26b7d47a3f/download/postnummeromrade.geojson',
    licence: 'NLOD — données ouvertes norvégiennes',
    fields: {
      name: ['POSTNUMMEROMRÅDEID.POSTNUMMER'],
      street: [],
      locality: ['POSTNUMMEROMRÅDEID.POSTSTED'],
      postcode: [],
      category: [],
      notes: ['KOMMUNENUMMER'],
    },
    note: 'Zones postales publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'ar-provinces',
    label: 'Provinces',
    country: 'AR',
    area: 'Argentine',
    theme: 'administrations',
    icon: '▥',
    color: '#c084fc',
    portal: 'https://datos.gob.ar',
    dataset: 'Servicio de normalización de direcciones y unidades territoriales',
    datasetUrl: 'https://datos.gob.ar/georef',
    resourceUrl: 'https://infra.datos.gob.ar/georef/provincias.geojson',
    licence: 'Licence ouverte — données ouvertes Argentine',
    fields: {
      name: ['nombre'],
      street: [],
      locality: [],
      postcode: [],
      category: ['categoria'],
      notes: ['iso_id'],
    },
    note: 'Provinces publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'ar-community-actors',
    label: 'Acteurs communautaires',
    country: 'AR',
    area: 'Argentine',
    theme: 'solidarite',
    icon: '◎',
    color: '#34d399',
    portal: 'https://datos.gob.ar',
    dataset: 'Comunidad Abierta — actores',
    datasetUrl:
      'https://datos.gob.ar/dataset/jgm-comunidad-abierta',
    resourceUrl:
      'https://infra.datos.gob.ar/catalog/jgm/dataset/25/distribution/25.4/download/comunidad-abierta-actores.geojson',
    licence: 'Licence ouverte — données ouvertes Argentine',
    fields: {
      name: ['institucion_principal', 'organismo'],
      street: ['domicilio'],
      locality: ['provincia'],
      postcode: [],
      category: ['tipo_comunidad'],
      notes: ['web', 'correo_electronico', 'telefono'],
    },
  },
  {
    id: 'ch-zug-parking-rules',
    label: 'Règlement de stationnement',
    country: 'CH',
    area: 'Zoug',
    theme: 'mobilite',
    icon: 'Ⓟ',
    color: '#60a5fa',
    portal: 'https://data.zg.ch',
    dataset: 'Parkplatzreglement Stadt Zug',
    datasetUrl: 'https://data.zg.ch/store/13/resource/131',
    resourceUrl: 'https://data.zg.ch/store/13/resource/131',
    licence: 'Open Government Data — canton de Zoug',
    fields: {
      name: ['typ'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['id'],
    },
    note: 'Zones de stationnement publiées à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'ch-zug-richtplan',
    label: 'Plan directeur communal',
    country: 'CH',
    area: 'Zoug',
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    portal: 'https://data.zg.ch',
    dataset: 'Kommunaler Richtplan Stadt Zug',
    datasetUrl: 'https://data.zg.ch/store/13/resource/121',
    resourceUrl: 'https://data.zg.ch/store/13/resource/121',
    licence: 'Open Government Data — canton de Zoug',
    fields: {
      name: ['titel'],
      street: [],
      locality: ['ortsbezeichnung'],
      postcode: [],
      category: ['verbindlichkeit'],
      notes: ['nummer', 'txt_massnahme'],
    },
    note:
      'Points, zones et tracés du plan directeur : zones publiées à leur centroïde et tracés à leur milieu, signalés comme estimés.',
  },
  {
    id: 'us-santa-monica-asthma',
    label: "Prévalence de l'asthme",
    country: 'US',
    area: 'Santa Monica (CA)',
    theme: 'sante',
    icon: '⚕',
    color: '#34d399',
    portal: 'https://data.santamonica.gov',
    dataset: 'EPH Asthma',
    datasetUrl:
      'https://data.santamonica.gov/dataset/eph-asthma',
    resourceUrl:
      'https://data.santamonica.gov/dataset/203c4e4a-fd82-4ec4-9494-e5d688938908/resource/6c6ea398-6f1a-4540-835b-ed8c3e6a86e9/download/ql_asthma2.geojson',
    licence: 'Open Data — Santa Monica',
    fields: {
      name: ['NAME'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['NAMELSAD', 'GEOID'],
    },
    metrics: { asthma_percent: ['Asthma Percent'] },
    note: 'Secteurs de recensement publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'us-santa-monica-canopy',
    label: 'Couverture arborée',
    country: 'US',
    area: 'Santa Monica (CA)',
    theme: 'environnement',
    icon: '♣',
    color: '#34d399',
    portal: 'https://data.santamonica.gov',
    dataset: 'OSLU Canopy Coverage',
    datasetUrl:
      'https://data.santamonica.gov/dataset/oslu-canopy-coverage',
    resourceUrl:
      'https://data.santamonica.gov/dataset/754d5a2c-bd94-44c4-95bd-8d5c6bfcd4ec/resource/d5aeed78-607a-45c9-9cc7-278cef3a9e50/download/neighborhood_organizations.geojson',
    licence: 'Open Data — Santa Monica',
    fields: {
      name: ['neighbor'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['url'],
    },
    metrics: { tree_coverage: ['tree_coverage'] },
    note: 'Quartiers publiés à leur centroïde, signalé comme estimé.',
  },
  {
    id: 'us-allegheny-air-quality',
    label: 'Stations de mesure de la qualité de l’air',
    country: 'US',
    area: 'Comté d’Allegheny (PA)',
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    portal: 'https://data.wprdc.org',
    dataset: 'Allegheny County Air Quality',
    datasetUrl:
      'https://data.wprdc.org/dataset/allegheny-county-air-quality',
    resourceUrl:
      'https://data.wprdc.org/dataset/c7b3266c-adc6-41c0-b19a-8d4353bfcdaf/resource/7f7072ce-7c19-4813-a45c-6135cf4505bb/download/sourcesites.geojson',
    licence: 'Open Data — WPRDC',
    fields: {
      name: ['SiteName'],
      street: ['address'],
      locality: ['County'],
      postcode: [],
      category: ['AirNowMnemonic'],
      notes: ['Description', 'Enabled'],
    },
  },
  {
    id: 'fr-paris-schools',
    label: 'Écoles élémentaires de Paris',
    country: 'FR',
    area: 'Paris',
    theme: 'education',
    icon: '✎',
    color: '#fbbf24',
    portal: 'https://opendata.paris.fr',
    dataset:
      'Ville de Paris — Établissements scolaires, écoles élémentaires (2025-2026)',
    datasetUrl:
      'https://opendata.paris.fr/explore/dataset/etablissements-scolaires-ecoles-elementaires/',
    resourceUrl: paris(
      'etablissements-scolaires-ecoles-elementaires',
      '&where=annee_scol%3D%222025-2026%22',
    ),
    licence: 'Open Database License (ODbL)',
    fields: {
      name: ['libelle'],
      street: ['adresse'],
      locality: ['arr_libelle'],
      postcode: [],
      category: ['type_etabl'],
      notes: ['annee_scol'],
    },
    note: 'Écoles élémentaires publiques de Paris, année scolaire 2025-2026.',
  },
  {
    id: 'fr-paris-public-parking',
    label: 'Stationnements en ouvrage de Paris',
    country: 'FR',
    area: 'Paris',
    theme: 'mobilite',
    icon: 'P',
    color: '#93c5fd',
    portal: 'https://opendata.paris.fr',
    dataset: 'Ville de Paris — Stationnement en ouvrage',
    datasetUrl:
      'https://opendata.paris.fr/explore/dataset/stationnement-en-ouvrage/',
    resourceUrl: paris('stationnement-en-ouvrage'),
    licence: 'Open Database License (ODbL)',
    fields: {
      name: ['nom'],
      street: ['adresse'],
      locality: ['arrdt'],
      postcode: [],
      category: ['type_ouvrage'],
      notes: ['nb_places', 'gratuit', 'type_usagers', 'url'],
    },
    metrics: { parking_spaces: ['nb_places'] },
  },
  {
    id: 'fr-paris-bike-share',
    label: 'Stations Vélib’ Paris',
    country: 'FR',
    area: 'Paris',
    theme: 'mobilite',
    icon: '🚲',
    color: '#60a5fa',
    portal: 'https://opendata.paris.fr',
    dataset: 'Ville de Paris — Vélib’ stations',
    datasetUrl:
      'https://opendata.paris.fr/explore/dataset/velib-emplacement-des-stations/',
    resourceUrl: paris('velib-emplacement-des-stations'),
    licence: 'Open Database License (ODbL)',
    fields: {
      name: ['name'],
      street: [],
      locality: [],
      postcode: [],
      category: [],
      notes: ['stationcode', 'capacity', 'station_opening_hours'],
    },
    metrics: { capacity: ['capacity'] },
  },
  ...CKAN_CENSUS_SOURCE_DEFS,
]);

/**
 * Les jeux sources restent la vérité de lecture : chacun porte un seul pays,
 * une licence et un niveau. Le catalogue public, lui, expose uniquement les
 * indicateurs mondiaux ci-dessous.
 */
export const ATLAS_SOURCE_LAYERS = Object.freeze(
  SOURCE_LAYER_DEFS.map((layer) => {
    const link = INDICATOR_BY_SOURCE.get(layer.id);
    if (!link)
      throw new Error(`source atlas sans indicateur mondial : ${layer.id}`);
    return Object.freeze({
      ...layer,
      indicator: link.indicator.id,
      level: link.level,
      levelLabel:
        link.indicator.levels[link.level] || `Niveau ${link.level}`,
    });
  }),
);

const declaredSources = new Set(ATLAS_SOURCE_LAYERS.map((layer) => layer.id));
const missingSources = [...INDICATOR_BY_SOURCE.keys()].filter(
  (id) => !declaredSources.has(id),
);
if (missingSources.length)
  throw new Error(
    `indicateur atlas sans source déclarée : ${missingSources.join(', ')}`,
  );

export const ATLAS_LAYERS = ATLAS_GLOBAL_LAYERS;

export const ATLAS_SOURCE_BY_ID = new Map(
  ATLAS_SOURCE_LAYERS.map((layer) => [layer.id, layer]),
);
export const ATLAS_BY_ID = new Map(
  ATLAS_LAYERS.map((layer) => [layer.id, layer]),
);

export function atlasLayer(id) {
  return ATLAS_BY_ID.get(String(id || '')) || null;
}

export function atlasSourceLayer(id) {
  return ATLAS_SOURCE_BY_ID.get(String(id || '')) || null;
}

function cacheFileFor(id) {
  return path.join(DEFAULT_CACHE_DIR, `${id}.json`);
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function textOf(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const numeric = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(numeric) ? numeric : null;
}

function pick(properties, keys = []) {
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value) return value.slice(0, 240);
  }
  return null;
}

/** Un titre CKAN peut être multilingue : on garde une chaîne, jamais un objet. */
function datasetTitle(dataset) {
  const title = dataset?.title;
  if (typeof title === 'string' && title.trim()) return title.trim();
  if (title && typeof title === 'object') {
    for (const key of ['fr', 'en', 'de', 'it']) {
      const value = title[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    const first = Object.values(title).find(
      (value) => typeof value === 'string' && value.trim(),
    );
    if (first) return first.trim();
  }
  return dataset?.name || dataset?.id || null;
}

function pickNumber(properties, keys = []) {
  for (const key of keys) {
    const value = finite(properties?.[key]);
    if (value !== null) return value;
  }
  return null;
}

/** Centroïde d'un anneau, avec la formule du lacet. */
function ringCentroid(ring) {
  let twiceArea = 0;
  let x = 0;
  let y = 0;
  let count = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [x1, y1] = ring[index] || [];
    const [x2, y2] = ring[(index + 1) % ring.length] || [];
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    x += (x1 + x2) * cross;
    y += (y1 + y2) * cross;
    count += 1;
  }
  if (!count) return null;
  if (Math.abs(twiceArea) < 1e-12) {
    // Anneau dégénéré (ligne) : moyenne des sommets, jamais un point inventé.
    const sum = ring.reduce(
      (acc, [lon, lat]) =>
        Number.isFinite(lon) && Number.isFinite(lat)
          ? { lon: acc.lon + lon, lat: acc.lat + lat, n: acc.n + 1 }
          : acc,
      { lon: 0, lat: 0, n: 0 },
    );
    return sum.n ? { lon: sum.lon / sum.n, lat: sum.lat / sum.n } : null;
  }
  const area = twiceArea / 2;
  return { lon: x / (6 * area), lat: y / (6 * area) };
}

/** Milieu d'un tracé, à mi-longueur, sur un segment réel. */
function lineMidpoint(coordinates) {
  const rows = (Array.isArray(coordinates) ? coordinates : []).filter(
    (point) => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1]),
  );
  if (!rows.length) return null;
  if (rows.length === 1) return { lon: rows[0][0], lat: rows[0][1] };
  const lengths = [];
  let total = 0;
  for (let index = 1; index < rows.length; index += 1) {
    const [x1, y1] = rows[index - 1];
    const [x2, y2] = rows[index];
    const length = Math.hypot(x2 - x1, y2 - y1);
    lengths.push(length);
    total += length;
  }
  if (!(total > 0)) return { lon: rows[0][0], lat: rows[0][1] };
  let remaining = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length) {
      const ratio = length ? remaining / length : 0;
      const [x1, y1] = rows[index];
      const [x2, y2] = rows[index + 1];
      return { lon: x1 + (x2 - x1) * ratio, lat: y1 + (y2 - y1) * ratio };
    }
    remaining -= length;
  }
  const [lon, lat] = rows[rows.length - 1];
  return { lon, lat };
}

function positionOf(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const type = geometry.type;
  const coordinates = geometry.coordinates;
  if (type === 'Point') {
    const [lon, lat] = coordinates || [];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return { lon, lat, basis: 'published-point', estimated: false };
  }
  if (type === 'MultiPoint') {
    const rows = (Array.isArray(coordinates) ? coordinates : []).filter(
      (point) => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1]),
    );
    if (!rows.length) return null;
    const lon = rows.reduce((sum, point) => sum + point[0], 0) / rows.length;
    const lat = rows.reduce((sum, point) => sum + point[1], 0) / rows.length;
    return { lon, lat, basis: 'multipoint-centroid', estimated: true };
  }
  if (type === 'LineString') {
    const midpoint = lineMidpoint(coordinates);
    if (!midpoint) return null;
    return { ...midpoint, basis: 'line-midpoint', estimated: true };
  }
  if (type === 'MultiLineString') {
    const lines = Array.isArray(coordinates) ? coordinates : [];
    let best = null;
    let bestLength = -1;
    for (const line of lines) {
      const midpoint = lineMidpoint(line);
      if (!midpoint) continue;
      const length = Array.isArray(line) ? line.length : 0;
      if (length > bestLength) {
        bestLength = length;
        best = midpoint;
      }
    }
    if (!best) return null;
    return { ...best, basis: 'multiline-midpoint', estimated: true };
  }
  if (type === 'Polygon') {
    const ring = Array.isArray(coordinates) ? coordinates[0] : null;
    const centroid = Array.isArray(ring) ? ringCentroid(ring) : null;
    if (!centroid) return null;
    return { ...centroid, basis: 'polygon-centroid', estimated: true };
  }
  if (type === 'MultiPolygon') {
    const polygons = Array.isArray(coordinates) ? coordinates : [];
    let best = null;
    let bestArea = -1;
    for (const polygon of polygons) {
      const ring = Array.isArray(polygon) ? polygon[0] : null;
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const centroid = ringCentroid(ring);
      if (!centroid) continue;
      if (ring.length > bestArea) {
        bestArea = ring.length;
        best = centroid;
      }
    }
    if (!best) return null;
    return { ...best, basis: 'multipolygon-centroid', estimated: true };
  }
  return null;
}

function insideBbox(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (lat < south || lat > north) return false;
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

/**
 * Convertit une FeatureCollection en points d'une couche. Une surface est
 * réduite à son centroïde, un tracé à son milieu ; les deux sont signalés
 * comme estimés.
 */
export function pointsFromGeojson(layer, geojson) {
  const features = Array.isArray(geojson?.features) ? geojson.features : [];
  const points = [];
  const skipped = {};
  const geometryTypes = {};
  const categories = {};
  const note = (reason) => {
    skipped[reason] = (skipped[reason] || 0) + 1;
  };
  let index = 0;
  for (const feature of features) {
    index += 1;
    const type = feature?.geometry?.type || 'none';
    geometryTypes[type] = (geometryTypes[type] || 0) + 1;
    const position = positionOf(feature?.geometry);
    if (!position) {
      note('sans géométrie exploitable');
      continue;
    }
    const { lon, lat } = position;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      note('coordonnée non numérique');
      continue;
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      note('coordonnée hors bornes');
      continue;
    }
    // Null island is a data defect, not a place: a point within ~100 m of
    // (0, 0) is refused like an absent coordinate, never published as real.
    if (Math.abs(lat) < 1e-3 && Math.abs(lon) < 1e-3) {
      note('coordonnée nulle');
      continue;
    }
    const properties = feature?.properties || {};
    const fields = layer.fields || {};
    const country = layer.countryFor?.(properties) || layer.country;
    if (layer.keepOnlyOwnCountry && country !== layer.country) {
      note('station hors du pays de la couche');
      continue;
    }
    const name = pick(properties, fields.name || []);
    const category = pick(properties, fields.category || []);
    if (category) categories[category] = (categories[category] || 0) + 1;
    const metrics = {};
    for (const [key, columns] of Object.entries(layer.metrics || {})) {
      const value = pickNumber(properties, columns);
      if (value !== null) metrics[key] = value;
    }
    points.push({
      id: `${layer.id}:${String(properties.id || properties.ID || index)}`,
      layerId: layer.id,
      layerLabel: layer.label,
      indicatorId: layer.indicator || null,
      sourceLayerId: layer.id,
      level: layer.level || 3,
      levelLabel: layer.levelLabel || 'Site',
      theme: layer.theme,
      country,
      countryLabel: COUNTRY_LABELS[country] || country,
      area: layer.area || null,
      name,
      label: name || `${layer.label} · ${layer.area || country}`,
      category,
      street: pick(properties, fields.street || []),
      locality: pick(properties, fields.locality || []),
      postcode: pick(properties, fields.postcode || []),
      notes: (fields.notes || [])
        .map((key) => [key, textOf(properties[key])])
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}: ${value}`),
      metrics,
      lat,
      lon,
      positionBasis: position.basis,
      positionEstimated: position.estimated,
      source: layer.dataset,
      sourceUrl: layer.datasetUrl,
      resourceUrl: layer.resourceUrl,
      licence: layer.licence,
      portal: layer.portal,
      fetchedAt: null,
    });
  }
  return {
    points,
    skipped,
    geometryTypes,
    categories,
    features: features.length,
    withoutCoordinates: features.length - points.length,
  };
}

/** Transforme des lignes du carnet StarNet en GeoJSON ponctuel. */
export function businessRowsToGeojson(rows, layer = {}) {
  const features = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const lat = Number(row?.lat);
    const lon = Number(row?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    if (!row?.name || !String(row.name).trim()) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: {
        id: row.id,
        name: String(row.name).trim(),
        address: row.address || null,
        city: row.city || null,
        postal_code: row.postal_code || null,
        activity: row.industry || row.naf || row.sector || null,
        status: row.status || null,
        registration: row.registration || null,
        source: row.source || null,
        website: row.website || null,
        uri: row.registry_url || null,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function businessGeojson(layer) {
  const file =
    process.env.GEV_BUSINESS_DB || path.join(ROOT, '.gev', 'business.sqlite');
  if (!fs.existsSync(file))
    throw new Error('carnet StarNet absent (GEV_BUSINESS_DB)');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT id, name, address, city, postal_code, industry, naf, sector,
                status, registration, source, website, registry_url, lat, lon
           FROM companies
          WHERE demo = 0 AND country = ?
            AND lat IS NOT NULL AND lon IS NOT NULL
            AND name IS NOT NULL AND TRIM(name) <> ''
          ORDER BY id
          LIMIT ?`,
      )
      .all(
        layer.businessCountry,
        Math.max(1, Number(layer.maxPoints) || 15_000),
      );
    return businessRowsToGeojson(rows, layer);
  } finally {
    db.close();
  }
}

async function fetchGeojson(
  url,
  { fetchImpl = globalThis.fetch, maxBytes = MAX_BYTES } = {},
) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/geo+json,application/json,*/*',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const cap = Math.max(1024, Number(maxBytes) || MAX_BYTES);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > cap)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(cap / (1024 * 1024))} Mo)`,
    );
  const body = await response.text();
  if (body.length > cap) throw new Error('fichier au-delà du plafond');
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('réponse non GeoJSON');
  }
}

function summarize(layer, points, extra) {
  const byCategory = {};
  for (const point of points)
    byCategory[point.category || 'non classé'] =
      (byCategory[point.category || 'non classé'] || 0) + 1;
  return {
    version: 1,
    layerId: layer.id,
    label: layer.label,
    indicator: layer.indicator || null,
    level: layer.level || null,
    levelLabel: layer.levelLabel || null,
    country: layer.country,
    countryLabel: COUNTRY_LABELS[layer.country] || layer.country,
    area: layer.area || null,
    theme: layer.theme,
    icon: layer.icon,
    color: layer.color,
    schema: 'layer-point/1',
    count: points.length,
    categories: byCategory,
    geometryTypes: extra.geometryTypes,
    skipped: extra.skipped,
    features: extra.features,
    withoutCoordinates: extra.withoutCoordinates,
    source: layer.dataset,
    sourceUrl: layer.datasetUrl,
    resourceUrl: layer.resourceUrl,
    licence: layer.licence,
    portal: layer.portal,
  };
}

export function atlasStatus(snapshot) {
  if (!snapshot) return { ok: false, layerId: null, error: 'couche inconnue' };
  return {
    ok: true,
    ...snapshot,
    points: undefined,
  };
}

/**
 * Charge une couche, avec cache. `force` refait la lecture ; une erreur laisse
 * le cache daté lisible plutôt que de vider la carte.
 */
export async function loadSourceSnapshot(
  id,
  {
    force = false,
    fetchImpl = globalThis.fetch,
    cacheFile = null,
    now = new Date(),
  } = {},
) {
  const layer = atlasSourceLayer(id);
  if (!layer) throw new Error(`Source d'atlas inconnue : ${id}`);
  if (layer.snapshotFile) {
    const snapshot = readJson(path.resolve(ROOT, layer.snapshotFile), null);
    if (!snapshot || !Array.isArray(snapshot.points))
      throw new Error(`${layer.id} : snapshot local absent ou illisible`);
    return { ...snapshot, cached: false, stale: false };
  }
  const file = cacheFile || cacheFileFor(layer.id);
  const cached = readJson(file, null);
  const ttl = (Number(layer.ttlHours) || CACHE_TTL_MS / 3_600_000) * 3_600_000;
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Array.isArray(cached.points) && age >= 0 && age < ttl)
    return { ...cached, cached: true };
  try {
    const urls =
      Array.isArray(layer.resourceUrls) && layer.resourceUrls.length
        ? layer.resourceUrls
        : [layer.resourceUrl];
    const maxBytes = Math.max(
      1024,
      Number(layer.maxBytes) || MAX_BYTES,
    );
    let geojson;
    if (layer.businessCountry) {
      geojson = businessGeojson(layer);
    } else if (urls.length === 1) {
      geojson = await fetchGeojson(urls[0], { fetchImpl, maxBytes });
    } else {
      // Une couche consolidée peut lire plusieurs ressources de même schéma
      // (par exemple les demandes d'urbanisme actives et annoncées).
      const features = [];
      for (const url of urls) {
        const part = await fetchGeojson(url, { fetchImpl, maxBytes });
        if (Array.isArray(part?.features)) features.push(...part.features);
      }
      geojson = { type: 'FeatureCollection', features };
    }
    const built = pointsFromGeojson(layer, geojson);
    const generatedAt = now.toISOString();
    const cap = Math.max(1, Number(layer.maxPoints) || 12_000);
    const stored = built.points.slice(0, cap);
    const snapshot = {
      ...summarize(layer, built.points, built),
      generatedAt,
      errors: [],
      stored: stored.length,
      truncated: built.points.length > stored.length,
      points: stored.map((point) => ({ ...point, fetchedAt: generatedAt })),
      cached: false,
    };
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(snapshot));
      fs.renameSync(temporary, file);
    }
    return snapshot;
  } catch (error) {
    const message = String(error?.message || error).slice(0, 300);
    if (cached && Array.isArray(cached.points))
      return { ...cached, cached: true, stale: true, error: message };
    throw new Error(`${layer.id} : ${message}`);
  }
}

function mergeCounts(target, source) {
  for (const [key, value] of Object.entries(source || {}))
    target[key] = (target[key] || 0) + (Number(value) || 0);
  return target;
}

/**
 * Charge une couche mondiale : elle agrège ses sources sans jamais perdre le
 * pays, la licence, le niveau ni l'identifiant du jeu d'origine de chaque
 * point. Une source absente fait échouer la couche entière : on ne publie pas
 * un indicateur mondial partiel en le faisant passer pour complet.
 */
export async function loadAtlasSnapshot(
  id,
  {
    force = false,
    fetchImpl = globalThis.fetch,
    cacheFile = null,
    now = new Date(),
  } = {},
) {
  const layer = atlasLayer(id);
  if (!layer) throw new Error(`Couche d'atlas inconnue : ${id}`);
  const file = cacheFile || cacheFileFor(layer.id);
  const parts = [];
  for (const source of layer.sourceLevels) {
    const snapshot = await loadSourceSnapshot(source.layerId, {
      force,
      fetchImpl,
      now,
    });
    parts.push({ source, snapshot });
  }
  const sourceStamp = parts
    .map(({ source, snapshot }) =>
      `${source.layerId}:${snapshot.generatedAt || ''}:${snapshot.count || 0}`,
    )
    .join('|');
  const cached = readJson(file, null);
  if (
    !force &&
    cached &&
    Array.isArray(cached.points) &&
    cached.sourceStamp === sourceStamp
  )
    return { ...cached, cached: true };

  const points = [];
  const sources = [];
  const skipped = {};
  const geometryTypes = {};
  const categories = {};
  const countries = new Set();
  for (const { source, snapshot } of parts) {
    const sourceLayer = atlasSourceLayer(source.layerId);
    const rows = Array.isArray(snapshot.points) ? snapshot.points : [];
    countries.add(sourceLayer.country);
    for (const point of rows) {
      const pointLevel = Number.isFinite(Number(point.level))
        ? Number(point.level)
        : source.level;
      points.push({
        ...point,
        layerId: layer.id,
        layerLabel: layer.label,
        indicatorId: layer.id,
        sourceLayerId: source.layerId,
        sourceLayerLabel: snapshot.label || sourceLayer.label,
        level: pointLevel,
        levelLabel:
          point.levelLabel ||
          layer.levels?.[pointLevel] ||
          layer.levelList?.find((entry) => entry.value === pointLevel)?.label ||
          `Niveau ${pointLevel}`,
      });
      categories[point.category || 'non classé'] =
        (categories[point.category || 'non classé'] || 0) + 1;
    }
    mergeCounts(skipped, snapshot.skipped);
    mergeCounts(geometryTypes, snapshot.geometryTypes);
    sources.push({
      id: source.layerId,
      label: snapshot.label || sourceLayer.label,
      country: sourceLayer.country,
      countryLabel: COUNTRY_LABELS[sourceLayer.country] || sourceLayer.country,
      level: source.level,
      levelLabel:
        layer.levelList?.find((entry) => entry.value === source.level)?.label ||
        `Niveau ${source.level}`,
      points: rows.length,
      source: snapshot.source || sourceLayer.dataset || null,
      sourceUrl: snapshot.sourceUrl || sourceLayer.datasetUrl || null,
      licence: snapshot.licence || sourceLayer.licence || null,
      generatedAt: snapshot.generatedAt || null,
      stale: snapshot.stale === true,
    });
  }
  const generatedAt = now.toISOString();
  const snapshot = {
    version: 1,
    schema: 'indicator-point/1',
    layerId: layer.id,
    label: layer.label,
    icon: layer.icon,
    color: layer.color,
    theme: layer.theme,
    kind: 'indicator',
    country: 'WORLD',
    countryLabel: COUNTRY_LABELS.WORLD,
    area: null,
    countries: [...countries].sort(),
    levels: layer.levelList,
    count: points.length,
    features: parts.reduce(
      (sum, part) => sum + (Number(part.snapshot.features) || 0),
      0,
    ),
    stored: points.length,
    truncated: parts.some((part) => part.snapshot.truncated === true),
    categories,
    geometryTypes,
    skipped,
    sources,
    source: `${sources.length} source${sources.length > 1 ? 's' : ''} · ${countries.size} pays`,
    licence: 'Licences par source',
    generatedAt,
    sourceStamp,
    errors: parts
      .filter((part) => part.snapshot.error)
      .map((part) => ({ source: part.source.layerId, error: part.snapshot.error })),
    points: points.map((point) => ({ ...point, fetchedAt: generatedAt })),
    cached: false,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(snapshot));
  fs.renameSync(temporary, file);
  return snapshot;
}

/** Caches présents, sans réseau : l'analyse pays reste bon marché. */
const snapshotCache = new Map();

export function readCachedSnapshot(id) {
  const file = cacheFileFor(id);
  try {
    const stat = fs.statSync(file);
    const cached = snapshotCache.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size)
      return cached.value;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    snapshotCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, value });
    return value;
  } catch {
    return null;
  }
}

/** Un snapshot de source, qu'il vienne du cache réseau ou du census local. */
function readSourceCache(id) {
  const layer = atlasSourceLayer(id);
  if (layer?.snapshotFile)
    return readJson(path.resolve(ROOT, layer.snapshotFile), null);
  return readCachedSnapshot(id);
}

export function filterAtlasPoints(
  snapshot,
  { country = null, theme = null, category = null, bbox = null, limit = 5000 } = {},
) {
  const countries = country
    ? String(country)
        .split(',')
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean)
    : null;
  const themes = theme
    ? String(theme)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const categories = category
    ? String(category)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const box = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  const cap = Math.max(1, Math.min(Number(limit) || 5000, 50_000));
  return (snapshot?.points || [])
    .filter((point) => !countries || countries.includes(point.country))
    .filter((point) => !themes || themes.includes(point.theme))
    .filter((point) => !categories || categories.includes(point.category))
    .filter((point) => !box || insideBbox(point.lat, point.lon, box))
    .slice(0, cap);
}

/** Le catalogue : une entrée par indicateur mondial, jamais par pays. */
export function atlasCatalog() {
  return ATLAS_LAYERS.map((layer) => {
    const parts = layer.sourceLevels.map((source) => ({
      source,
      cached: readSourceCache(source.layerId),
      layer: atlasSourceLayer(source.layerId),
    }));
    const points = parts.reduce(
      (sum, part) =>
        sum +
        (Array.isArray(part.cached?.points)
          ? Number(part.cached.count) || part.cached.points.length
          : 0),
      0,
    );
    const countries = [
      ...new Set(parts.map((part) => part.layer?.country).filter(Boolean)),
    ].sort();
    return {
      id: layer.id,
      label: layer.label,
      icon: layer.icon,
      color: layer.color,
      theme: layer.theme,
      country: 'WORLD',
      countryLabel: COUNTRY_LABELS.WORLD,
      area: null,
      kind: 'indicator',
      geometry: 'point',
      source:
        parts.length === 1
          ? parts[0].layer?.dataset || 'source unique'
          : `${parts.length} sources consolidées`,
      sourceCount: parts.length,
      countries,
      countryLabels: countries.map(
        (code) => COUNTRY_LABELS[code] || code,
      ),
      levels: layer.levelList,
      licence: 'Licences par source',
      note: layer.description || null,
      endpoint: `/api/pipeline/atlas/${layer.id}/points`,
      statusEndpoint: `/api/pipeline/atlas/${layer.id}/status`,
      points,
      loaded: parts.length > 0 && parts.every((part) => Array.isArray(part.cached?.points)),
      truncated: parts.some((part) => part.cached?.truncated === true),
      generatedAt:
        parts
          .map((part) => part.cached?.generatedAt)
          .filter(Boolean)
          .sort()
          .at(-1) || null,
    };
  });
}

/** Répartition par thème et par pays source, derrière les indicateurs. */
export function atlasBreakdown() {
  const countries = {};
  const themes = {};
  let pointsTotal = 0;
  for (const layer of ATLAS_LAYERS) {
    themes[layer.theme] = (themes[layer.theme] || 0) + 1;
    for (const source of layer.sourceLevels) {
      const sourceLayer = atlasSourceLayer(source.layerId);
      if (!sourceLayer) continue;
      const code = sourceLayer.country;
      if (!countries[code])
        countries[code] = {
          code,
          label: COUNTRY_LABELS[code] || code,
          layers: 0,
          sources: 0,
          themes: {},
          points: 0,
          loadedLayers: 0,
          _indicators: new Set(),
        };
      const country = countries[code];
      country.sources += 1;
      country._indicators.add(layer.id);
      country.themes[layer.theme] = (country.themes[layer.theme] || 0) + 1;
      const cached = readSourceCache(source.layerId);
      if (Array.isArray(cached?.points)) {
        const count = Number(cached.count) || cached.points.length;
        country.points += count;
        pointsTotal += count;
        country.loadedLayers += 1;
      }
    }
  }
  return {
    layers: ATLAS_LAYERS.length,
    sources: ATLAS_SOURCE_LAYERS.length,
    points: pointsTotal,
    countries: Object.values(countries).map((country) => {
      const { _indicators, ...rest } = country;
      return { ...rest, layers: _indicators.size };
    }),
    themes,
  };
}

/**
 * Le pays d'un portail. Les portails nationaux ont un identifiant court ; les
 * portails locaux de DataPortals sont nommés un par un, pour qu'une ville
 * brésilienne ne se retrouve pas dans un seau « international ».
 */
const PORTAL_COUNTRY = Object.freeze({
  au: 'AU',
  ca: 'CA',
  uk: 'GB',
  ua: 'UA',
  hk: 'HK',
  il: 'IL',
  cl: 'CL',
  ie: 'IE',
  ch: 'CH',
  'dp:city-of-boston': 'US',
  'dp:city-of-santa-monica': 'US',
  'dp:wprdc': 'US',
  'dp:minnesota_geospatial_commons': 'US',
  'dp:opencom-no': 'NO',
  'dp:lincolnshire-open-data': 'GB',
  'dp:opendatani_info': 'GB',
  'dp:datos-gob-ar': 'AR',
  'dp:open-data-nepal': 'NP',
  'dp:open_nrw': 'DE',
  'dp:rheinland-pfalz': 'DE',
  'dp:opendata-jersey': 'JE',
  'dp:open_data_ps': 'PS',
  'dp:southafrica_vulekamali': 'ZA',
  'dp:brisbane_datastore': 'AU',
  'dp:data-catalogue-suisse-government': 'CH',
  'dp:alagoas-em-dados-e-informacoes': 'BR',
  'dp:dados-abertos-estado-de-mg': 'BR',
  'dp:transparencia-pe': 'BR',
  'dp:dados-abertos-distrito-federal': 'BR',
  'dp:dados-legislativos-senado': 'BR',
  'dp:datapoa': 'BR',
  'dp:dados-abertos-tce-rs': 'BR',
  'dp:dados-recife': 'BR',
  'dp:dados-rs': 'BR',
  'dp:datario': 'BR',
  'dp:dados-natal': 'BR',
  'dp:dados-belo-horizonte': 'BR',
  'dp:dados-sao-paulo': 'BR',
  'dp:portal-dados-urbanos-uff': 'BR',
  'dp:opendata-com-pk': 'PK',
});

const GEO_FORMATS = Object.freeze([
  'GeoJSON',
  'WMS',
  'WFS',
  'KML',
  'SHP',
  'ArcGIS GeoServices REST API',
  'GPKG',
  'GDB',
  'tif',
]);

/**
 * L'analyse par pays : ce que chaque portail du registre annonce réellement,
 * avec ses volumes géo, et ce que l'atlas en publie déjà.
 */
export function countryAnalysis(survey) {
  const countries = {};
  const ensure = (code, label) => {
    if (!countries[code])
      countries[code] = {
        code,
        label: label || COUNTRY_LABELS[code] || code,
        portals: [],
        datasets: 0,
        geoFormats: {},
        reachablePortals: 0,
        failedPortals: 0,
        layers: 0,
        points: 0,
        themes: {},
      };
    return countries[code];
  };
  for (const portal of survey?.portals || []) {
    const code =
      PORTAL_COUNTRY[portal.id] ||
      (/^dp:/.test(portal.id)
        ? 'INTL'
        : String(portal.id).slice(0, 2).toUpperCase());
    const country = ensure(
      code,
      code === 'INTL' ? 'Portails locaux non rattachés' : null,
    );
    country.portals.push({ id: portal.id, label: portal.label, base: portal.base });
    if (portal.ok) {
      country.reachablePortals += 1;
      country.datasets += Number(portal.count) || 0;
      for (const format of GEO_FORMATS) {
        const count = Number(portal.formats?.[format]) || 0;
        if (count)
          country.geoFormats[format] = (country.geoFormats[format] || 0) + count;
      }
    } else country.failedPortals += 1;
  }
  for (const layer of ATLAS_SOURCE_LAYERS) {
    const country = ensure(layer.country);
    country.layers += 1;
    country.themes[layer.theme] = (country.themes[layer.theme] || 0) + 1;
    const cached = readSourceCache(layer.id);
    if (Array.isArray(cached?.points))
      country.points += Number(cached.count) || cached.points.length;
  }
  return Object.values(countries).sort(
    (left, right) => right.datasets - left.datasets,
  );
}

const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const discoveryCache = new Map();
const DISCOVERY_MAX_BYTES = 6 * 1024 * 1024;

/** Une ressource GeoJSON lisible, pas un service ni une archive. */
function isGeojsonResource(resource) {
  const format = String(resource?.format || '').trim();
  const url = String(resource?.url || '');
  if (!url) return false;
  if (
    /\/(?:wfs|wms|arcgis)\b|\/(?:map|feature|image)server\b|service=(?:wfs|wms)\b|\.(?:zip|kml|kmz|shp|gpkg|7z|gz)(?:\?|$)/i.test(
      url,
    )
  )
    return false;
  return /^geojson$/i.test(format) || /\.geojson(?:\?|$)/i.test(url);
}

async function searchPage(
  base,
  { mode, query, rows, start, fetchImpl },
) {
  const url = new URL(`${base}/api/3/action/package_search`);
  url.searchParams.set('rows', String(rows));
  url.searchParams.set('start', String(start));
  if (mode === 'fq') url.searchParams.set('fq', 'res_format:GeoJSON');
  else if (mode === 'q')
    url.searchParams.set(
      'q',
      query ? `${query} res_format:GeoJSON` : 'res_format:GeoJSON',
    );
  else url.searchParams.set('q', query || 'geojson');
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    // Some national portals answer a 40-row page in 20–40 s; a shorter guard
    // made a reachable portal look empty.
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * Mesure un portail : cherche ses ressources GeoJSON et compte les points
 * réellement publiés. C'est l'étape « on estime et on rapproche » : le nombre
 * annoncé par le portail ne devient un nombre de points qu'après lecture.
 *
 * Trois modes de recherche sont essayés dans l'ordre (`fq`, `q` filtré,
 * recherche libre) : un portail qui n'expose pas le faciété `res_format`
 * reste mesurable. Une ressource lue mais sans point est une ressource
 * rejetée, avec son motif.
 */
export async function discoverPortalPoints({
  portal,
  query = '',
  maxDatasets = 5,
  maxResources = 5,
  maxPages = 1,
  start = 0,
  fetchImpl = globalThis.fetch,
  maxBytes = DISCOVERY_MAX_BYTES,
} = {}) {
  const base = String(portal || '')
    .replace(/\/+$/, '')
    .replace(/\/api\/3(\/action)?$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error('portail http(s) requis');
  const rows = Math.max(1, Math.min(Number(maxDatasets) || 5, 100));
  const pages = Math.max(1, Math.min(Number(maxPages) || 1, 10));
  const offset = Math.max(0, Number(start) || 0);
  const resourceCap = Math.max(1, Math.min(Number(maxResources) || 5, 40));
  const cacheKey = `${base}|${query}|${rows}|${resourceCap}|${pages}|${offset}`;
  const cached = discoveryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS)
    return { ...cached.value, cached: true };

  let mode = null;
  let announced = null;
  let payload = null;
  let lastError = null;
  for (const candidate of ['fq', 'q', 'text']) {
    try {
      const attempt = await searchPage(base, {
        mode: candidate,
        query,
        rows: 1,
        start: 0,
        fetchImpl,
      });
      const count = Number(attempt?.result?.count);
      if (!payload) {
        payload = attempt;
        announced = Number.isFinite(count) ? count : null;
        mode = candidate;
      }
      if (Number.isFinite(count) && count > 0) {
        payload = attempt;
        announced = count;
        mode = candidate;
        break;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (!payload)
    return {
      ok: false,
      portal: base,
      error: String(lastError?.message || lastError || 'recherche impossible').slice(
        0,
        240,
      ),
      datasets: 0,
      resources: [],
      rejected: [],
    };

  const datasets = [];
  let cursor = offset;
  let warning = null;
  for (let page = 0; page < pages; page += 1) {
    let batch;
    try {
      batch = await searchPage(base, {
        mode,
        query,
        rows,
        start: cursor,
        fetchImpl,
      });
    } catch (error) {
      // A slow second page must not erase the datasets already measured.
      warning = String(error?.message || error).slice(0, 240);
      break;
    }
    const results = Array.isArray(batch?.result?.results)
      ? batch.result.results
      : [];
    datasets.push(...results);
    if (results.length < rows) break;
    cursor += results.length;
  }

  const resources = [];
  let inspected = 0;
  for (const dataset of datasets) {
    if (inspected >= resourceCap) break;
    const candidates = (Array.isArray(dataset?.resources) ? dataset.resources : [])
      .filter(isGeojsonResource)
      .slice(0, 1);
    for (const resource of candidates) {
      if (inspected >= resourceCap) break;
      inspected += 1;
      const url = String(resource?.url || '');
      const row = {
        dataset: datasetTitle(dataset),
        datasetId: dataset.id || dataset.name || null,
        datasetUrl: dataset.name
          ? `${base}/dataset/${encodeURIComponent(dataset.name)}`
          : null,
        organisation:
          dataset.organization?.title || dataset.organization?.name || null,
        licence: dataset.license_title || dataset.license_id || null,
        resource: resource.name || resource.id || null,
        format: resource.format || null,
        url,
        features: null,
        points: null,
        geometryTypes: {},
        fields: [],
        error: null,
        reason: null,
      };
      try {
        const geojson = await fetchGeojson(url, { fetchImpl, maxBytes });
        const built = pointsFromGeojson(
          {
            id: `discover:${row.datasetId}`,
            label: row.dataset || 'Ressource',
            theme: 'discovery',
            country: 'INTL',
            fields: {},
          },
          geojson,
        );
        row.features = built.features;
        row.points = built.points.length;
        row.geometryTypes = built.geometryTypes;
        row.fields = Object.keys(geojson?.features?.[0]?.properties || {}).slice(
          0,
          20,
        );
        if (!row.points) {
          if (built.features === 0) row.reason = 'collection vide';
          else if (built.skipped['coordonnée hors bornes'])
            row.reason =
              'coordonnées hors bornes (projection non EPSG:4326 probable)';
          else if (built.skipped['coordonnée nulle'])
            row.reason = 'coordonnées nulles';
          else row.reason = 'aucune géométrie exploitable';
        }
      } catch (error) {
        row.error = String(error?.message || error).slice(0, 200);
        row.reason = row.error;
      }
      resources.push(row);
    }
  }
  const value = {
    ok: true,
    portal: base,
    mode,
    warning,
    announced: Number.isFinite(announced) ? announced : null,
    datasets: datasets.length,
    inspected: resources.length,
    readable: resources.filter((row) => !row.error).length,
    pointResources: resources.filter((row) => Number(row.points) > 0).length,
    points: resources.reduce((sum, row) => sum + (Number(row.points) || 0), 0),
    resources,
    rejected: resources
      .filter((row) => !(Number(row.points) > 0))
      .map((row) => ({
        dataset: row.dataset,
        url: row.url,
        reason: row.reason,
      })),
  };
  discoveryCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

export { DEFAULT_CACHE_DIR as ATLAS_CACHE_DIR };

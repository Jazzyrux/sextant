/**
 * Catalogue des indicateurs mondiaux de l'atlas.
 *
 * Un indicateur est UNE couche mondiale. Les jeux de données localisés sont
 * ses sources : chaque source garde son pays, sa licence, son niveau
 * administratif et sa provenance sur chacun de ses points. Ajouter un pays ne
 * crée jamais une nouvelle couche : on ajoute une source à l'indicateur.
 *
 * `level` est un rang de territorialité : 1 = maille large, 2 = maille
 * intermédiaire, 3 = entité/local. La carte affiche les mailles larges au
 * dézoom et ajoute les mailles fines en zoomant.
 */
import { msg } from '../../i18n/marker.js';

const levelLabels = (labels) => Object.freeze(labels);

const member = (layerId, level = 3) => Object.freeze({ layerId, level });

const LEVEL = msg('Niveau');

// Six domaines de lecture pour la cinquantaine d'indicateurs : la carte garde
// un bouton par indicateur, mais le panneau ne les jette plus dans « Autres
// couches ». L'ordre est celui du panneau.
const THEME_DOMAINS = Object.freeze({
  sante: { order: 10, label: msg('Santé & secours') },
  secours: { order: 10, label: msg('Santé & secours') },
  education: { order: 20, label: msg('Éducation & culture') },
  culture: { order: 20, label: msg('Éducation & culture') },
  patrimoine: { order: 20, label: msg('Éducation & culture') },
  mobilite: { order: 30, label: msg('Mobilité & énergie') },
  energie: { order: 30, label: msg('Mobilité & énergie') },
  accessibilite: { order: 30, label: msg('Mobilité & énergie') },
  environnement: { order: 40, label: msg('Environnement & urbanisme') },
  dechets: { order: 40, label: msg('Environnement & urbanisme') },
  eau: { order: 40, label: msg('Environnement & urbanisme') },
  urbanisme: { order: 40, label: msg('Environnement & urbanisme') },
  immobilier_public: { order: 40, label: msg('Environnement & urbanisme') },
  statistique: { order: 45, label: msg('Observations transversales') },
  solidarite: { order: 50, label: msg('Société & administrations') },
  loisir: { order: 50, label: msg('Société & administrations') },
  administrations: { order: 50, label: msg('Société & administrations') },
  entreprises: { order: 50, label: msg('Société & administrations') },
  securite: { order: 50, label: msg('Société & administrations') },
});

const indicator = ({
  id,
  label,
  theme,
  icon,
  color,
  members,
  levels,
  description = '',
  aggregate = 0,
  categoryColors = null,
}) => {
  const domain = THEME_DOMAINS[theme] || {
    order: 90,
    label: msg('Autres indicateurs'),
  };
  return Object.freeze({
    id,
    label,
    theme,
    icon,
    color,
    description,
    panelGroup: domain.label,
    panelGroupOrder: domain.order,
    members: Object.freeze(members.map((entry) => Object.freeze(entry))),
    levels: Object.freeze(levels),
    // Une couche dense peut demander une agrégation par maille : la couche
    // garde tous ses points, l'écran regroupe pour rester lisible.
    ...(aggregate ? { aggregate } : {}),
    ...(categoryColors ? { categoryColors } : {}),
  });
};

const SITE = levelLabels({ 3: msg('Site') });
const ZONE = levelLabels({ 2: msg('Zone') });
const BUILDING = levelLabels({ 3: msg('Bâtiment') });
const ESTABLISHMENT = levelLabels({ 3: msg('Établissement') });

export const ATLAS_INDICATORS = Object.freeze([
  indicator({
    id: 'hospitals',
    label: msg('Hôpitaux'),
    theme: 'sante',
    icon: '✚',
    color: '#f87171',
    members: [member('trafford-hospitals')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'fire-stations',
    label: msg('Casernes de pompiers'),
    theme: 'secours',
    icon: '🚒',
    color: '#fb923c',
    members: [member('trafford-fire-stations')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'gp-practices',
    label: msg('Cabinets de médecine générale'),
    theme: 'sante',
    icon: '⚕',
    color: '#34d399',
    members: [member('trafford-gp')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'dentists',
    label: msg('Dentistes'),
    theme: 'sante',
    icon: '🦷',
    color: '#22d3ee',
    members: [member('trafford-dentists')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'care-homes',
    label: msg('Établissements de soins'),
    theme: 'sante',
    icon: '⌂',
    color: '#c084fc',
    members: [member('trafford-care-homes')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'mental-health-services',
    label: msg('Services de santé mentale'),
    theme: 'sante',
    icon: '◎',
    color: '#a5b4fc',
    members: [member('trafford-mental-health')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'schools',
    label: msg('Écoles et collèges'),
    theme: 'education',
    icon: '✎',
    color: '#fbbf24',
    members: [member('trafford-schools'), member('fr-paris-schools')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'ev-charging',
    label: msg('Bornes de recharge électrique'),
    theme: 'mobilite',
    icon: '⚡',
    color: '#4ade80',
    members: [member('trafford-ev-charging'), member('basel-ev-charging')],
    levels: SITE,
    description:
      'Un seul indicateur mondial ; Trafford et Bâle sont deux sources branchées dessus.',
  }),
  indicator({
    id: 'bus-stops',
    label: msg('Arrêts de bus'),
    theme: 'mobilite',
    icon: '🚌',
    color: '#60a5fa',
    members: [member('trafford-bus-stops')],
    levels: SITE,
  }),
  indicator({
    id: 'food-banks',
    label: msg('Banques alimentaires'),
    theme: 'solidarite',
    icon: '▣',
    color: '#f472b6',
    members: [member('trafford-food-banks')],
    levels: SITE,
  }),
  indicator({
    id: 'places-of-worship',
    label: msg('Lieux de culte'),
    theme: 'patrimoine',
    icon: '⌂',
    color: '#fcd34d',
    members: [member('trafford-worship')],
    levels: ESTABLISHMENT,
  }),
  indicator({
    id: 'sports-clubs',
    label: msg('Clubs sportifs'),
    theme: 'loisir',
    icon: '⚽',
    color: '#2dd4bf',
    members: [member('trafford-sports-clubs')],
    levels: SITE,
  }),
  indicator({
    id: 'green-space-access',
    label: msg('Accès aux espaces verts et à la nature'),
    theme: 'environnement',
    icon: '❦',
    color: '#86efac',
    members: [
      member('trafford-green-access', 2),
      member('no-stavanger-outdoor-access', 2),
    ],
    levels: ZONE,
    description:
      'Deux mesures locales du même indicateur d’accès, conservées comme sources distinctes.',
  }),
  indicator({
    id: 'public-parking',
    label: msg('Parkings publics'),
    theme: 'mobilite',
    icon: 'P',
    color: '#93c5fd',
    members: [member('basel-parking'), member('fr-paris-public-parking')],
    levels: SITE,
  }),
  indicator({
    id: 'waste-dumps',
    label: msg('Dépôts sauvages'),
    theme: 'environnement',
    icon: '◍',
    color: '#a3a3a3',
    members: [member('basel-waste')],
    levels: SITE,
  }),
  indicator({
    id: 'graffiti',
    label: msg('Graffitis'),
    theme: 'environnement',
    icon: '✕',
    color: '#f0abfc',
    members: [member('basel-graffiti')],
    levels: SITE,
  }),
  indicator({
    id: 'microclimate-stations',
    label: msg('Stations microclimat'),
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    members: [
      member('basel-climate'),
      member('basel-climate-de'),
      member('basel-climate-fr'),
    ],
    levels: SITE,
    description:
      'Le réseau bâlois traversait trois pays ; il est désormais une seule couche, avec le pays de chaque station sur le point.',
  }),
  indicator({
    id: 'public-properties',
    label: msg('Patrimoine immobilier public'),
    theme: 'immobilier_public',
    icon: '▤',
    color: '#fca5a5',
    members: [
      member('hk-gpa-properties'),
      member('hk-surplus-accommodation'),
      member('hk-domestic-properties'),
    ],
    levels: BUILDING,
    description:
      'Trois jeux hongkongais du même indicateur, distingués par leur statut et leur catégorie de bien.',
  }),
  indicator({
    id: 'waste-collection-points',
    label: msg('Points de collecte des déchets'),
    theme: 'dechets',
    icon: '◍',
    color: '#94a3b8',
    members: [
      member('au-kingston-bins'),
      member('no-stavanger-underground-bins'),
    ],
    levels: SITE,
  }),
  indicator({
    id: 'planning-applications',
    label: msg("Demandes d'urbanisme"),
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    members: [member('au-kingston-planning')],
    levels: SITE,
  }),
  indicator({
    id: 'water-quality',
    label: msg("Qualité de l'eau"),
    theme: 'eau',
    icon: '≈',
    color: '#38bdf8',
    members: [member('au-wimmera-water', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'transit-equipment',
    label: msg('Équipements de transport'),
    theme: 'mobilite',
    icon: '🚇',
    color: '#60a5fa',
    members: [member('ca-artm-equipment')],
    levels: SITE,
  }),
  indicator({
    id: 'bike-parking',
    label: msg('Stationnements vélo'),
    theme: 'mobilite',
    icon: '🚲',
    color: '#60a5fa',
    members: [member('ie-dlr-bike-parking')],
    levels: SITE,
  }),
  indicator({
    id: 'speed-limits',
    label: msg('Panneaux de limitation de vitesse'),
    theme: 'mobilite',
    icon: '⛨',
    color: '#fb923c',
    members: [member('ie-dlr-speed-signs')],
    levels: SITE,
  }),
  indicator({
    id: 'cultural-venues',
    label: msg('Lieux culturels et bibliothèques'),
    theme: 'culture',
    icon: '✦',
    color: '#f0abfc',
    members: [member('ie-dlr-libraries'), member('ie-dlr-arts-venues')],
    levels: SITE,
    description:
      'Bibliothèques et lieux culturels partagent un indicateur ; la catégorie du point dit lequel.',
  }),
  indicator({
    id: 'unfinished-housing',
    label: msg('Logements inachevés'),
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    members: [member('ie-dlr-unfinished-housing')],
    levels: BUILDING,
  }),
  indicator({
    id: 'bike-share',
    label: msg('Vélos en libre-service'),
    theme: 'mobilite',
    icon: '🚲',
    color: '#60a5fa',
    // Paris : le flux GBFS Vélib’ en direct remplace le jeu figé ODbL.
    members: [member('no-rogaland-bike-share')],
    levels: SITE,
  }),
  indicator({
    id: 'bike-repair',
    label: msg('Stations de réparation vélo'),
    theme: 'mobilite',
    icon: '🔧',
    color: '#60a5fa',
    members: [member('ie-dlr-bike-maintenance')],
    levels: SITE,
  }),
  indicator({
    id: 'advertising',
    label: msg('Supports publicitaires'),
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    members: [member('ua-chernivtsi-advertising')],
    levels: SITE,
  }),
  indicator({
    id: 'park-entrances',
    label: msg('Entrées de parc sans marches'),
    theme: 'accessibilite',
    icon: '♿',
    color: '#a78bfa',
    members: [member('us-boston-park-entrances')],
    levels: SITE,
  }),
  indicator({
    id: 'accessible-parks',
    label: msg('Parcs accessibles'),
    theme: 'accessibilite',
    icon: '♿',
    color: '#a78bfa',
    members: [member('us-boston-accessible-parks')],
    levels: SITE,
  }),
  indicator({
    id: 'petrol-stations',
    label: msg('Stations-service'),
    theme: 'energie',
    icon: '⛽',
    color: '#facc15',
    members: [member('gb-petrol-stations')],
    levels: SITE,
  }),
  indicator({
    id: 'administrative-areas',
    label: msg('Découpage administratif'),
    theme: 'administrations',
    icon: '▥',
    color: '#c084fc',
    members: [
      member('ar-provinces', 1),
      member('au-states', 1),
      member('ar-local-governments', 2),
      member('ca-artm-sectors', 2),
      member('no-stavanger-postal-areas', 2),
    ],
    levels: levelLabels({
      1: msg('Province'),
      2: msg('Collectivité locale / secteur / zone postale'),
    }),
    description:
      'Les mailles larges restent visibles au dézoom ; les mailles locales apparaissent en zoomant.',
  }),
  indicator({
    id: 'urban-projects',
    label: msg('Projets urbains'),
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    members: [member('br-belo-horizonte-urban-projects')],
    levels: SITE,
  }),
  indicator({
    id: 'air-quality-observations',
    label: msg("Qualité de l'air — mesures publiées"),
    theme: 'environnement',
    icon: '≈',
    color: '#5eead4',
    members: [
      member('ca-bc-air-zones', 1),
      member('us-allegheny-air-quality', 3),
    ],
    levels: levelLabels({
      1: msg('Zone de qualité'),
      3: msg('Station de mesure'),
    }),
    description:
      'Une couche, deux niveaux : zones régionales au dézoom, stations au zoom.',
  }),
  indicator({
    id: 'carbon-storage-licences',
    label: msg('Licences de stockage carbone'),
    theme: 'energie',
    icon: '⚡',
    color: '#facc15',
    members: [member('gb-carbon-storage-licences', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'petroleum-licences',
    label: msg('Licences pétrolières onshore'),
    theme: 'energie',
    icon: '⚡',
    color: '#facc15',
    members: [member('gb-onshore-petroleum-licences', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'street-performers',
    label: msg('Cliqueurs de Loutsk'),
    theme: 'culture',
    icon: '✦',
    color: '#f0abfc',
    members: [member('ua-lutsk-shouters')],
    levels: SITE,
  }),
  indicator({
    id: 'roadworks',
    label: msg('Travaux routiers'),
    theme: 'mobilite',
    icon: '⚠',
    color: '#fbbf24',
    members: [member('hk-roadworks')],
    levels: SITE,
  }),
  indicator({
    id: 'geosites',
    label: msg('Sites géologiques'),
    theme: 'patrimoine',
    icon: '◆',
    color: '#a78bfa',
    members: [member('ie-wicklow-geosites')],
    levels: SITE,
  }),
  indicator({
    id: 'water-catchments',
    label: msg('Bassins versants'),
    theme: 'eau',
    icon: '≈',
    color: '#38bdf8',
    members: [member('au-brisbane-catchments', 2)],
    levels: levelLabels({ 2: msg('Zone') }),
    description:
      'Les bassins versants publiés en polygones par la ville de Brisbane, posés à leur centroïde, signalé comme estimé.',
  }),
  indicator({
    id: 'mineral-sites',
    label: msg('Sites miniers et gisements'),
    theme: 'energie',
    icon: '◆',
    color: '#a855f7',
    members: [member('au-mines')],
    levels: SITE,
    description:
      'Les sites publiés par le MRDS de l’USGS, avec leur minerai principal et leur État : gisements, mines et usines mélangés par la source.',
  }),
  indicator({
    id: 'population',
    label: msg('Population'),
    theme: 'administrations',
    icon: '▦',
    color: '#fbbf24',
    members: [
      member('us-boston-population-city', 1),
      member('au-cities', 1),
      member('us-boston-population-neighborhoods', 2),
      member('us-boston-population-tracts', 3),
    ],
    levels: levelLabels({
      1: msg('Ville'),
      2: msg('Quartier'),
      3: msg('Secteur de recensement'),
    }),
    description:
      'Une couche, trois niveaux territoriaux : la ville au dézoom, les quartiers puis les secteurs en zoomant.',
  }),
  indicator({
    id: 'bathing-temperature',
    label: msg('Températures de baignade'),
    theme: 'environnement',
    icon: '≈',
    color: '#38bdf8',
    members: [member('no-stavanger-bathing')],
    levels: SITE,
  }),
  indicator({
    id: 'resident-parking',
    label: msg('Stationnement résidentiel'),
    theme: 'mobilite',
    icon: 'Ⓟ',
    color: '#60a5fa',
    members: [member('no-stavanger-resident-parking', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'parking-rules',
    label: msg('Règlement de stationnement'),
    theme: 'mobilite',
    icon: 'Ⓟ',
    color: '#60a5fa',
    members: [member('ch-zug-parking-rules', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'community-actors',
    label: msg('Acteurs communautaires'),
    theme: 'solidarite',
    icon: '◎',
    color: '#34d399',
    members: [member('ar-community-actors')],
    levels: SITE,
  }),
  indicator({
    id: 'zoning-plan',
    label: msg('Plan directeur communal'),
    theme: 'urbanisme',
    icon: '▦',
    color: '#fbbf24',
    members: [member('ch-zug-richtplan', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'asthma-prevalence',
    label: msg("Prévalence de l'asthme"),
    theme: 'sante',
    icon: '⚕',
    color: '#34d399',
    members: [member('us-santa-monica-asthma', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'tree-canopy',
    label: msg('Couverture arborée'),
    theme: 'environnement',
    icon: '♣',
    color: '#34d399',
    members: [member('us-santa-monica-canopy', 2)],
    levels: ZONE,
  }),
  indicator({
    id: 'statistical-observations',
    label: msg('Observations statistiques localisées'),
    theme: 'statistique',
    icon: '▦',
    color: '#94a3b8',
    description:
      'Jeux CKAN examinés un par un et localisés par leur géométrie, leurs colonnes, leur datastore ou un nom de lieu ; un point par lieu, avec le nombre de jeux qui le documentent.',
    members: [
      member('ckan-au', 2),
      member('ckan-ca', 2),
      member('ckan-uk', 2),
      member('ckan-ua', 2),
      member('ckan-hk', 2),
      member('ckan-il', 2),
      member('ckan-cl', 2),
      member('ckan-ie', 2),
      member('ckan-boston', 2),
      member('ckan-stavanger', 2),
      member('ckan-tce-rs', 2),
      member('ckan-rs', 2),
      member('ckan-ar', 2),
      member('ckan-swiss', 2),
      member('ckan-pk', 2),
      member('ckan-belo-horizonte', 2),
      member('ckan-sao-paulo', 2),
      member('ckan-santa-monica', 2),
      member('ckan-wprdc', 2),
    ],
    levels: ZONE,
  }),
  // France — cinq sources nationales, une couche chacune. Chaque indicateur
  // reste mondial : une autre source du même thème s'y ajoute sans créer de
  // couche pays.
  indicator({
    id: 'addresses',
    label: msg('Adresses'),
    theme: 'administrations',
    icon: '⌂',
    color: '#94a3b8',
    members: [member('fr-ban-adresses')],
    levels: SITE,
    // La maille de base est de 500 m ; l'écran l'élargit au dézoom. Elle est
    // calculée sur les points réels, jamais stockée comme une seconde couche.
    aggregate: 0.005,
    // Le type publié colore le point ; le nom de la voie reste le libellé.
    // Les valeurs sont celles que la BAN publie réellement (mesurées sur le
    // magasin) ; une valeur inconnue garde la couleur de l'indicateur.
    categoryColors: Object.freeze({
      'entrée': '#94a3b8',
      'logement': '#c084fc',
      'bâtiment': '#60a5fa',
      'parcelle': '#34d399',
      'lieu-dit': '#fbbf24',
      'segment': '#64748b',
      'délivrance postale': '#f472b6',
      'cage d’escalier': '#22d3ee',
      'service technique': '#a3e635',
      'autre': '#cbd5e1',
    }),
    description:
      'La Base Adresse Nationale : un point par adresse publiée, avec sa voie, sa commune et son code postal.',
  }),
  indicator({
    id: 'property-sales',
    label: msg('Ventes immobilières'),
    theme: 'urbanisme',
    icon: '⌂',
    color: '#fbbf24',
    members: [member('fr-dvf-sales')],
    levels: SITE,
    description:
      'Les valeurs foncières géolocalisées : un point par ligne de mutation, avec sa date, sa nature et son prix publié.',
  }),
  indicator({
    id: 'cadastral-parcels',
    label: msg('Parcelles cadastrales'),
    theme: 'urbanisme',
    icon: '▦',
    color: '#a3a3a3',
    members: [member('fr-cadastre-parcels')],
    levels: SITE,
    description:
      'Le plan cadastral informatisé, lu par son service WFS ; une parcelle est publiée à son centroïde, signalé comme estimé.',
  }),
  indicator({
    id: 'natural-hazards',
    label: msg('Risques naturels et technologiques'),
    theme: 'environnement',
    icon: '⚠',
    color: '#fb923c',
    members: [member('fr-georisques-risks', 2)],
    levels: ZONE,
    description:
      'Les risques recensés par commune (Géorisques) : la source ne publie aucune coordonnée, chaque point est le centre publié de la commune.',
  }),
  indicator({
    id: 'transit-vehicles',
    label: msg('Véhicules de transport en temps réel'),
    theme: 'mobilite',
    icon: '🚌',
    color: '#34d399',
    members: [member('fr-gtfsrt-vehicles')],
    levels: SITE,
    description:
      'Les positions de véhicules publiées en GTFS-Realtime : une lecture instantanée, avec l’heure du flux sur chaque point.',
  }),
]);

export const INDICATOR_BY_ID = new Map(
  ATLAS_INDICATORS.map((entry) => [entry.id, entry]),
);

export const INDICATOR_BY_SOURCE = new Map();
for (const entry of ATLAS_INDICATORS) {
  for (const source of entry.members) {
    if (INDICATOR_BY_SOURCE.has(source.layerId))
      throw new Error(`source atlas reliée deux fois : ${source.layerId}`);
    INDICATOR_BY_SOURCE.set(source.layerId, {
      indicator: entry,
      level: source.level,
    });
  }
}

/** Une couche mondiale prête à être exposée par le pipeline. */
export function indicatorLayer(entry) {
  const levels = [...new Set(entry.members.map((source) => source.level))].sort(
    (left, right) => left - right,
  );
  return Object.freeze({
    ...entry,
    id: entry.id,
    label: entry.label,
    theme: entry.theme,
    icon: entry.icon,
    color: entry.color,
    kind: 'indicator',
    country: 'WORLD',
    area: null,
    endpoint: `/api/pipeline/atlas/${entry.id}/points`,
    members: Object.freeze(entry.members.map((source) => source.layerId)),
    sourceLevels: Object.freeze(
      entry.members.map((source) => Object.freeze({ ...source })),
    ),
    levelList: Object.freeze(
      levels.map((value) =>
        Object.freeze({
          value,
          label: entry.levels[value] || `${LEVEL} ${value}`,
        }),
      ),
    ),
  });
}

export const ATLAS_GLOBAL_LAYERS = Object.freeze(
  ATLAS_INDICATORS.map(indicatorLayer),
);

export function globalLayerById(id) {
  return (
    ATLAS_GLOBAL_LAYERS.find((entry) => entry.id === String(id || '')) || null
  );
}

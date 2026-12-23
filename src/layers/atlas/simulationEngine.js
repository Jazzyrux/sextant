/* ATLAS — moteur de simulation paramétrable (pièce 2).
 *
 * Une seule logique partagée par les 42 types du catalogue : chaque type est
 * une recette (critères, couches réelles requises, primitives, mode de rendu
 * par défaut). Le moteur ne lit jamais le réseau : la route
 * `/api/atlas/simulation` lui transmet les données réelles collectées via les
 * routes ATLAS existantes (`zone-flux`, `zone-travel`, `zone-referentials`,
 * `wfs-zone`). Une source manquante produit un blocage chiffré et nommé,
 * jamais un résultat inventé.
 */
import { msg } from '../../i18n/marker.js';
import {
  CHOROPLETH_METHOD,
  CHOROPLETH_RAMP,
  bucketOf,
  colorForBucket,
  quantileThresholds,
} from './choropleth.js';
import {
  RENDER_MODES,
  colonnesMaille,
  primitiveClassement,
  primitiveIsochrone,
  primitiveMaille,
  primitiveReseau,
  primitiveScore,
  primitiveSeuils,
  primitiveTournee,
  round,
  sourceManquanteSeuil,
} from './simulationPrimitives.js';

export { RENDER_MODES } from './simulationPrimitives.js';
export const MAX_TRAVEL_POINTS = 6;
export const METRIQUES = Object.freeze({
  etablissements: Object.freeze({ label: msg('Établissements'), unite: 'établissements' }),
  population: Object.freeze({ label: msg('Population'), unite: 'habitants' }),
  communes: Object.freeze({ label: msg('Communes'), unite: 'communes' }),
  ventes: Object.freeze({ label: msg('Ventes DVF'), unite: 'ventes' }),
  prix_m2: Object.freeze({ label: msg('Prix au m²'), unite: '€/m²' }),
  parcelles: Object.freeze({ label: msg('Parcelles'), unite: 'parcelles' }),
  surface_parcelle: Object.freeze({ label: msg('Surface cadastrale'), unite: 'm²' }),
  permis: Object.freeze({ label: msg('Permis'), unite: 'permis' }),
  logements: Object.freeze({ label: msg('Logements autorisés'), unite: 'logements' }),
  risques: Object.freeze({ label: msg('Risques localisés'), unite: 'objets' }),
  adresses: Object.freeze({ label: msg('Adresses'), unite: 'adresses' }),
  routes: Object.freeze({ label: msg('Routes'), unite: 'tronçons' }),
  densite_pour_10000: Object.freeze({ label: msg('Densité pour 10 000 hab.'), unite: 'pour 10 000 hab.' }),
  marches: Object.freeze({ label: msg('Avis de marchés publics'), unite: 'avis' }),
});

/** Extracteurs de métriques réelles, par couche ATLAS déjà branchée. */
export const EXTRACTEURS = Object.freeze({
  entreprises: (feature) => {
    const total = nombreDe(feature, 'etablissements');
    return { metriques: { etablissements: total != null && total >= 0 ? total : 1 } };
  },
  population: (feature) => {
    const value = nombreDe(feature, 'population', 'population_municipale');
    return {
      metriques: { communes: 1 },
      sommes: value != null ? { population: value } : {},
    };
  },
  dvf: (feature) => {
    const count = nombreDe(feature, 'ventes', 'mutations', 'count');
    const prix = nombreDe(feature, 'prixM2', 'prix_m2');
    return {
      metriques: { ventes: count != null && count >= 0 ? count : 1 },
      moyennes: prix != null ? { prix_m2: prix } : {},
    };
  },
  cadastre: (feature) => {
    const parcelles = nombreDe(feature, 'parcelles', 'nb_parcelles', 'count');
    const surface = nombreDe(feature, 'contenance', 'surface');
    return {
      metriques: { parcelles: parcelles != null && parcelles >= 0 ? parcelles : 1 },
      sommes: surface != null ? { surface_parcelle: surface } : {},
    };
  },
  permis: (feature) => {
    const permis = nombreDe(feature, 'permis', 'count');
    const logements = nombreDe(feature, 'NB_LGT_TOT_CREES', 'logements');
    return {
      metriques: { permis: permis != null && permis >= 0 ? permis : 1 },
      sommes: logements != null ? { logements } : {},
    };
  },
  georisques: (feature) => {
    const total = nombreDe(feature, 'risques');
    return { metriques: { risques: total != null && total >= 0 ? total : 1 } };
  },
  ban: (feature) => {
    const total = nombreDe(feature, 'adresses');
    return { metriques: { adresses: total != null && total >= 0 ? total : 1 } };
  },
  routes: (feature) => {
    const total = nombreDe(feature, 'routes');
    return { metriques: { routes: total != null && total >= 0 ? total : 1 } };
  },
  'marches-publics-boamp': (feature) => {
    const value = nombreDe(feature, 'nbval', 'count', 'marches');
    return { metriques: { marches: value != null && value >= 0 ? value : 1 } };
  },
});

const nombreDe = (feature, ...keys) => {
  const sources = [feature?.properties, feature?.attributes, feature];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      if (!(key in source)) continue;
      const value = Number(String(source[key]).replace(',', '.'));
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
};

const critere = (metrique, poids = 1, sens = 'max') => ({ metrique, poids, sens });

/** Couches réelles qui portent chaque métrique de score (traçabilité). */
export const SOURCE_METRIQUES = Object.freeze({
  etablissements: ['entreprises'],
  population: ['population'],
  communes: ['population'],
  ventes: ['dvf'],
  prix_m2: ['dvf'],
  parcelles: ['cadastre'],
  surface_parcelle: ['cadastre'],
  permis: ['permis'],
  logements: ['permis'],
  risques: ['georisques'],
  adresses: ['ban'],
  routes: ['roads'],
  densite_pour_10000: ['population', 'entreprises'],
  marches: ['marches-publics-boamp'],
});

/**
 * Recettes des 42 types : toutes partagent le même pipeline et les mêmes
 * primitives (maille, score, classement, seuils, isochrone, réseau, tournée).
 * `couches` = couches réelles zone-flux requises ; `wfs` = couches WFS
 * requises ; `voyage` = primitive exigeant la matrice de trajet réelle.
 */
export const SIMULATION_TYPES = Object.freeze({
  implantation_point: {
    libelle: "Score d'implantation multi-critères",
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['entreprises', 'population', 'dvf'],
    criteres: [critere('etablissements', 2), critere('population', 2), critere('prix_m2', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'carte_choroplethe',
  },
  chalandise_captive: {
    libelle: 'Zone de chalandise et captation',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises'],
    criteres: [critere('population', 2), critere('etablissements', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'isochrones',
  },
  densite_concurrentielle: {
    libelle: 'Densité et pression concurrentielle',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['entreprises', 'population'],
    criteres: [critere('densite_pour_10000', 2), critere('etablissements', 1)],
    metriqueCarte: 'densite_pour_10000',
    renduDefaut: 'cercles',
  },
  isochrones_acces: {
    libelle: 'Accessibilité isochrone',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises'],
    criteres: [critere('population', 2), critere('etablissements', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'isochrones',
  },
  tournee_terrain: {
    libelle: 'Tournée de terrain optimisée',
    primitives: ['maille', 'score', 'classement', 'tournee', 'seuils'],
    couches: ['entreprises', 'ban'],
    criteres: [critere('etablissements', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'tournee',
  },
  reseau_logistique: {
    libelle: 'Réseau logistique et flux',
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'population'],
    criteres: [critere('etablissements', 2), critere('population', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'reseau',
  },
  stress_foncier: {
    libelle: 'Pression et disponibilité foncière',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['dvf', 'cadastre', 'permis'],
    criteres: [critere('prix_m2', 2), critere('parcelles', 1), critere('permis', 1)],
    metriqueCarte: 'prix_m2',
    renduDefaut: 'carte_choroplethe',
  },
  potentiel_solaire_toiture: {
    libelle: 'Potentiel solaire sur toiture',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['cadastre', 'entreprises'],
    criteres: [critere('surface_parcelle', 2), critere('etablissements', 1)],
    metriqueCarte: 'surface_parcelle',
    renduDefaut: 'heatmap',
  },
  risque_site: {
    libelle: "Exposition aux risques d'un site",
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['georisques', 'entreprises'],
    criteres: [critere('risques', 2), critere('etablissements', 1)],
    metriqueCarte: 'risques',
    renduDefaut: 'heatmap',
  },
  franchise_maillage: {
    libelle: 'Maillage de franchise et cannibalisation',
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'population', 'dvf'],
    criteres: [critere('etablissements', 2), critere('population', 2), critere('prix_m2', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'cercles',
  },
  prospection_entreprises: {
    libelle: "Prospection d'entreprises ciblées",
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['entreprises', 'population'],
    criteres: [critere('etablissements', 2), critere('population', 1), critere('densite_pour_10000', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'cercles',
  },
  zap_artificialisation: {
    libelle: 'Veille artificialisation et ZAN',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['permis', 'cadastre'],
    criteres: [critere('permis', 2), critere('parcelles', 1), critere('surface_parcelle', 1)],
    metriqueCarte: 'permis',
    renduDefaut: 'carte_choroplethe',
  },
  permis_pipeline: {
    libelle: 'Pipeline de permis et projets',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['permis'],
    criteres: [critere('permis', 2), critere('logements', 1)],
    metriqueCarte: 'permis',
    renduDefaut: 'tableau_classe',
  },
  vacance_logement: {
    libelle: 'Repérage de vacance et potentiel',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['dvf', 'cadastre'],
    criteres: [critere('ventes', 1), critere('prix_m2', 2, 'min'), critere('parcelles', 1)],
    metriqueCarte: 'ventes',
    renduDefaut: 'carte_choroplethe',
  },
  mixite_locative: {
    libelle: 'Équilibre et mixité locative',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['dvf', 'population'],
    criteres: [critere('prix_m2', 2, 'min'), critere('population', 1), critere('ventes', 1)],
    metriqueCarte: 'prix_m2',
    renduDefaut: 'carte_choroplethe',
  },
  mobilite_employes: {
    libelle: 'Accessibilité emploi et bassin de main-d’œuvre',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises'],
    criteres: [critere('population', 2), critere('etablissements', 2), critere('densite_pour_10000', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'isochrones',
  },
  charge_voirie: {
    libelle: 'Charge de voirie et accès livraisons',
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'ban'],
    wfs: ['roads'],
    criteres: [critere('etablissements', 2), critere('routes', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'heatmap',
  },
  acces_sante: {
    libelle: 'Accès aux soins et offre médicale',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises'],
    criteres: [critere('population', 2), critere('etablissements', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'isochrones',
  },
  resilience_approvisionnement: {
    libelle: "Résilience d'approvisionnement",
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'population'],
    criteres: [critere('etablissements', 2), critere('population', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'reseau',
  },
  foncier_agricole: {
    libelle: 'Foncier agricole et friches',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['cadastre', 'dvf'],
    criteres: [critere('parcelles', 2), critere('surface_parcelle', 2), critere('prix_m2', 1)],
    metriqueCarte: 'surface_parcelle',
    renduDefaut: 'carte_choroplethe',
  },
  contraintes_patrimoine: {
    libelle: 'Contraintes patrimoniales et environnementales',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['georisques', 'cadastre'],
    criteres: [critere('risques', 2), critere('parcelles', 1)],
    metriqueCarte: 'risques',
    renduDefaut: 'carte_choroplethe',
  },
  reconversion_friche: {
    libelle: 'Reconversion de friche ou site',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['cadastre', 'georisques', 'dvf'],
    criteres: [critere('surface_parcelle', 2), critere('risques', 1), critere('prix_m2', 1)],
    metriqueCarte: 'surface_parcelle',
    renduDefaut: 'cercles',
  },
  tarification_zoned: {
    libelle: 'Tarification zonée',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['population', 'dvf'],
    criteres: [critere('population', 2), critere('prix_m2', 2)],
    metriqueCarte: 'prix_m2',
    renduDefaut: 'carte_choroplethe',
  },
  maintenance_parc: {
    libelle: 'Maintenance et tournées de parc',
    primitives: ['maille', 'score', 'classement', 'tournee', 'reseau', 'seuils'],
    couches: ['entreprises', 'ban'],
    criteres: [critere('etablissements', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'tournee',
  },
  couverture_equipements: {
    libelle: 'Couverture en équipements et services',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['entreprises', 'population'],
    criteres: [critere('densite_pour_10000', 2), critere('population', 2), critere('etablissements', 1)],
    metriqueCarte: 'densite_pour_10000',
    renduDefaut: 'heatmap',
  },
  scoring_risque: {
    libelle: 'Scoring territorial de risque',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['georisques', 'dvf', 'population'],
    criteres: [critere('risques', 2), critere('prix_m2', 1, 'min'), critere('population', 1)],
    metriqueCarte: 'risques',
    renduDefaut: 'tableau_classe',
  },
  benchmark_territoires: {
    libelle: 'Benchmark et classement de territoires',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['population', 'dvf', 'entreprises'],
    criteres: [critere('population', 1), critere('prix_m2', 1), critere('etablissements', 1), critere('densite_pour_10000', 1)],
    metriqueCarte: 'score',
    renduDefaut: 'tableau_classe',
  },
  simulation_choc: {
    libelle: 'Simulation de choc et scénarios',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['dvf', 'entreprises', 'population'],
    criteres: [critere('prix_m2', 2), critere('etablissements', 2), critere('population', 1)],
    metriqueCarte: 'prix_m2',
    renduDefaut: 'tableau_classe',
  },
  allocation_budget: {
    libelle: 'Allocation budgétaire multi-territoires',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['population', 'dvf', 'entreprises'],
    criteres: [critere('population', 2), critere('prix_m2', 1), critere('etablissements', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'tableau_classe',
  },
  calibrage_rh: {
    libelle: 'Calibrage RH et vivier local',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises'],
    criteres: [critere('population', 2), critere('etablissements', 2)],
    metriqueCarte: 'population',
    renduDefaut: 'cercles',
  },
  veille_concurrentielle: {
    libelle: 'Veille concurrentielle et ouvertures',
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'ban'],
    criteres: [critere('etablissements', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'reseau',
  },
  flux_frequentation: {
    libelle: 'Estimation de fréquentation',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'entreprises', 'ban'],
    criteres: [critere('population', 2), critere('etablissements', 1), critere('adresses', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'heatmap',
  },
  accessibilite_pmr: {
    libelle: 'Accessibilité PMR et mobilité réduite',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'seuils'],
    couches: ['population', 'ban'],
    criteres: [critere('population', 2), critere('adresses', 1)],
    metriqueCarte: 'adresses',
    renduDefaut: 'isochrones',
  },
  batiments_vacants: {
    libelle: 'Détection de bâtiments vacants',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['cadastre', 'dvf'],
    criteres: [critere('parcelles', 1), critere('ventes', 1), critere('prix_m2', 1, 'min')],
    metriqueCarte: 'ventes',
    renduDefaut: 'carte_choroplethe',
  },
  dynamique_prix: {
    libelle: 'Dynamique des prix immobiliers',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['dvf'],
    criteres: [critere('prix_m2', 2), critere('ventes', 2)],
    metriqueCarte: 'prix_m2',
    renduDefaut: 'carte_choroplethe',
  },
  ciblage_renovation: {
    libelle: 'Ciblage rénovation énergétique',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['cadastre', 'dvf', 'population'],
    criteres: [critere('parcelles', 1), critere('prix_m2', 2, 'min'), critere('population', 1)],
    metriqueCarte: 'parcelles',
    renduDefaut: 'carte_choroplethe',
  },
  stress_hydrique: {
    libelle: 'Stress hydrique et eau',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['georisques', 'population'],
    criteres: [critere('risques', 2), critere('population', 1)],
    metriqueCarte: 'risques',
    renduDefaut: 'heatmap',
  },
  dernier_km: {
    libelle: 'Logistique du dernier kilomètre',
    primitives: ['maille', 'score', 'classement', 'isochrone', 'reseau', 'seuils'],
    couches: ['entreprises', 'ban'],
    criteres: [critere('etablissements', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'isochrones',
  },
  veille_marches: {
    libelle: 'Veille marchés publics et actualités',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: [],
    zones: ['marches-publics-boamp'],
    criteres: [critere('marches', 1)],
    metriqueCarte: 'marches',
    renduDefaut: 'tableau_classe',
  },
  tourisme_flux: {
    libelle: 'Flux touristiques et saisonnalité',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['population', 'entreprises', 'dvf'],
    criteres: [critere('population', 2), critere('etablissements', 1), critere('prix_m2', 1)],
    metriqueCarte: 'population',
    renduDefaut: 'heatmap',
  },
  controle_urbanisme: {
    libelle: 'Contrôle réglementaire et urbanisme',
    primitives: ['maille', 'score', 'classement', 'seuils'],
    couches: ['permis', 'cadastre'],
    criteres: [critere('permis', 2), critere('parcelles', 1)],
    metriqueCarte: 'permis',
    renduDefaut: 'carte_choroplethe',
  },
  reseau_partenaires: {
    libelle: 'Réseau de partenaires et fournisseurs',
    primitives: ['maille', 'score', 'classement', 'reseau', 'seuils'],
    couches: ['entreprises', 'ban'],
    criteres: [critere('etablissements', 2), critere('adresses', 1)],
    metriqueCarte: 'etablissements',
    renduDefaut: 'reseau',
  },
});

export const SIMULATION_TYPE_IDS = Object.freeze(Object.keys(SIMULATION_TYPES));

/** Normalise un paramètre de seuil reçu en query string (JSON ou clé:valeur). */
export function normaliserObjetParametre(value) {
  if (value == null || value === '') return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  const text = String(value).trim();
  if (!text) return {};
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  const out = {};
  for (const pair of text.split(/[,;]/)) {
    const index = pair.indexOf(':');
    if (index <= 0) continue;
    const key = pair.slice(0, index).trim();
    const raw = pair.slice(index + 1).trim();
    const number = Number(raw);
    out[key] = raw !== '' && Number.isFinite(number) ? number : raw;
  }
  return out;
}

function formaterNombre(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const rounded = Math.abs(number) >= 100 ? Math.round(number) : Math.round(number * 100) / 100;
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function preuveBlocage(details) {
  if (!details || typeof details !== 'object') return null;
  const preuve = {};
  if (details.request) preuve.request = String(details.request).slice(0, 600);
  if (details.sourceUrl) preuve.sourceUrl = String(details.sourceUrl).slice(0, 300);
  if (details.explication) preuve.explication = String(details.explication).slice(0, 400);
  if (details.response) preuve.responseTestee = String(details.response).slice(0, 600);
  if (Array.isArray(details.portailsTestes) && details.portailsTestes.length) {
    preuve.portailsTestes = details.portailsTestes.slice(0, 12).map((p) => ({
      nom: p?.nom || null, url: p?.url || null, host: p?.host || null, type: p?.type || null,
    }));
  }
  return Object.keys(preuve).length ? preuve : null;
}

function blocage(code, source, raison, chiffres = {}, preuve = null) {
  return { code, source, raison, chiffres: { ...chiffres }, ...(preuve && typeof preuve === 'object' ? { preuve } : {}) };
}

function featuresDeZones(layer, entry) {
  const payload = entry?.meta || entry?.payload || {};
  if (Array.isArray(entry?.features)) return entry.features;
  if (Array.isArray(payload.features)) return payload.features;
  if (Array.isArray(payload.points)) {
    return payload.points.map((row, index) => {
      if (Array.isArray(row)) {
        const lat = Number(row[0]);
        const lon = Number(row[1]);
        const count = Number(row[2] ?? row[3] ?? 1);
        return { id: `${layer}:p${index}`, lat, lon, properties: { nbval: Number.isFinite(count) ? count : 1 } };
      }
      const lat = Number(row?.lat);
      const lon = Number(row?.lon);
      const count = Number(row?.nbval ?? row?.count ?? 1);
      return { id: `${layer}:p${index}`, ...row, lat, lon, properties: { ...(row?.properties || {}), nbval: Number.isFinite(count) ? count : 1 } };
    }).filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
  }
  if (Array.isArray(payload.zones)) {
    return payload.zones.map((zone, index) => {
      const w = Number(zone?.w ?? zone?.bbox?.[0]);
      const s = Number(zone?.s ?? zone?.bbox?.[1]);
      const e = Number(zone?.e ?? zone?.bbox?.[2]);
      const n = Number(zone?.n ?? zone?.bbox?.[3]);
      if (![w, s, e, n].every(Number.isFinite)) return null;
      const nbval = Number(zone?.nbval ?? zone?.count ?? 0);
      return {
        id: `${layer}:z${index}`,
        libelle: `Zone ${index + 1}`,
        lat: (s + n) / 2,
        lon: (w + e) / 2,
        bounds: [w, s, e, n],
        properties: { nbval: Number.isFinite(nbval) ? nbval : 0, cellules: Number(zone?.cells ?? 0) },
      };
    }).filter(Boolean);
  }
  return [];
}

function sourcesResume(couches, wfs, zones, mesureLe = null) {
  const rows = [];
  for (const [layer, entry] of Object.entries(couches || {})) {
    rows.push({
      couche: layer,
      type: 'zone-flux',
      ok: entry?.ok !== false,
      consulteLe: entry?.meta?.consulteLe || mesureLe || null,
      cached: entry?.meta?.cached === true,
      objets: Number(entry?.meta?.objets ?? entry?.features?.length ?? entry?.objets ?? 0),
      objetsLus: Number(entry?.meta?.objectsRead ?? entry?.features?.length ?? 0),
      pages: Number(entry?.meta?.pages ?? 0),
      bytes: Number(entry?.meta?.bytes ?? 0),
      fallback: Boolean(entry?.meta?.fallback),
      source: entry?.meta?.source?.name || null,
      endpoint: entry?.meta?.source?.endpoint || null,
      license: entry?.meta?.source?.license || null,
      ...(entry?.meta?.source?.origine ? { origineSource: entry.meta.source.origine } : {}),
      ...(entry?.meta?.note ? { note: entry.meta.note } : {}),
      ...(entry?.meta?.substitution ? { substitution: entry.meta.substitution } : {}),
    });
  }
  for (const [layer, entry] of Object.entries(wfs || {})) {
    rows.push({
      couche: `wfs:${layer}`,
      type: 'wfs-zone',
      ok: entry?.ok !== false,
      consulteLe: entry?.meta?.consulteLe || mesureLe || null,
      cached: entry?.meta?.cached === true,
      objets: Number(entry?.objets ?? entry?.features?.length ?? 0),
      objetsLus: Number(entry?.meta?.objectsRead ?? entry?.objets ?? entry?.features?.length ?? 0),
      pages: Number(entry?.meta?.pages ?? 0),
      bytes: Number(entry?.meta?.bytes ?? 0),
      fallback: Boolean(entry?.meta?.fallback),
      source: entry?.meta?.source?.name || null,
      endpoint: entry?.meta?.source?.endpoint || null,
      license: entry?.meta?.source?.license || null,
      ...(entry?.meta?.source?.origine ? { origineSource: entry.meta.source.origine } : {}),
    });
  }
  for (const [layer, entry] of Object.entries(zones || {})) {
    const meta = entry?.meta || {};
    rows.push({
      couche: layer,
      type: 'zones',
      ok: entry?.ok !== false,
      consulteLe: meta.consulteLe || mesureLe || null,
      cached: meta.cached === true,
      objets: Number(meta.nbvalTotal ?? 0),
      objetsLus: Number(meta.pointsTotal ?? meta.pointsInBounds ?? meta.nbvalTotal ?? 0),
      pointsDansBbox: Number(meta.pointsInBounds ?? meta.pointsTotal ?? 0),
      pages: Number(meta.shards ?? 0),
      bytes: 0,
      fallback: Boolean(meta.fallback),
      source: meta.provider || meta.label || meta.source?.name || layer,
      endpoint: meta.endpoint || `/api/atlas/zones?layer=${layer}`,
      license: meta.license || meta.attribution || null,
    });
  }
  return rows;
}

function renduVide(mode) {
  return {
    mode,
    legende: null,
    tableau: { colonnes: [], lignes: [] },
    cellules: [],
    cercles: [],
    isochrones: null,
    reseau: null,
    tournee: null,
  };
}

function construireTableau(rows, recipe, mode) {
  const metricKeys = [...new Set((recipe.criteres || []).map((c) => c.metrique))]
    .concat([recipe.metriqueCarte].filter(Boolean));
  const colonnes = [
    { cle: 'rang', label: msg('Rang') },
    { cle: 'libelle', label: msg('Maille') },
    { cle: 'score', label: msg('Score /100') },
    ...metricKeys.map((key) => ({ cle: key, label: METRIQUES[key]?.label || key, unite: METRIQUES[key]?.unite || null })),
    { cle: 'conforme', label: msg('Seuils') },
    { cle: 'lat', label: msg('Latitude') },
    { cle: 'lon', label: msg('Longitude') },
  ];
  const lignes = rows.slice(0, 64).map((row) => ({
    rang: row.rang,
    id: row.id,
    libelle: row.libelle,
    lat: row.lat,
    lon: row.lon,
    score: row.score,
    valeur: recipe.metriqueCarte === 'score' ? row.score : (row.metriques?.[recipe.metriqueCarte] ?? null),
    unite: recipe.metriqueCarte === 'score' ? 'score /100' : (METRIQUES[recipe.metriqueCarte]?.unite || null),
    conforme: row.conforme === true ? true : row.conforme === false ? false : null,
    seuils: { conforme: row.conforme === true ? true : row.conforme === false ? false : null, evaluations: row.seuils_evalues || [] },
    metriques: { ...row.metriques },
    notes_criteres: row.scores_criteres || {},
    exemples: row.exemples || [],
    rang_rendu: mode === 'tableau_classe' ? row.rang : undefined,
  }));
  return { colonnes, lignes };
}

function construireLegende({ mode, rows, recipe }) {
  const metricKey = recipe.metriqueCarte;
  const meta = metricKey && metricKey !== 'score' ? METRIQUES[metricKey] : { label: msg('Score'), unite: 'score /100' };
  const values = rows
    .map((row) => (metricKey === 'score' ? Number(row.score) : Number(row.metriques?.[metricKey])))
    .filter(Number.isFinite);
  const thresholds = quantileThresholds(values, 6);
  const classesCount = Math.max(1, thresholds.length - 1);
  const totals = new Map();
  for (const value of values) {
    const index = bucketOf(value, thresholds);
    totals.set(index, (totals.get(index) || 0) + 1);
  }
  const classes = [];
  for (let index = 0; index < classesCount; index += 1) {
    const from = thresholds[index];
    const to = thresholds[index + 1] ?? thresholds[index];
    classes.push({
      index,
      de: round(from, 2),
      a: round(to, 2),
      couleur: colorForBucket(index, classesCount - 1),
      libelle: from === to
        ? `${formaterNombre(from)} ${meta.unite}`
        : `${formaterNombre(from)} – ${formaterNombre(to)} ${meta.unite}`,
      nombre: totals.get(index) || 0,
    });
  }
  return {
    mode,
    methode: CHOROPLETH_METHOD,
    palette: CHOROPLETH_RAMP,
    titre: `Classes par quantiles · ${meta.label}`,
    metrique: metricKey || 'score',
    unite: meta.unite,
    min: values.length ? round(Math.min(...values), 2) : null,
    max: values.length ? round(Math.max(...values), 2) : null,
    seuils: thresholds.map((value) => round(value, 2)),
    classes,
  };
}

function valeursDeRendu(rows, recipe) {
  const metricKey = recipe.metriqueCarte;
  return rows.map((row) => {
    const raw = metricKey === 'score' ? row.score : row.metriques?.[metricKey];
    const value = Number(raw);
    return { ...row, valeur_rendu: Number.isFinite(value) ? value : Number(row.score) || 0 };
  });
}

function enrichirAvecClasses(rows, legende) {
  const { seuils, classes } = legende;
  const maxValeur = Math.max(1, ...rows.map((row) => Number(row.valeur_rendu) || 0));
  return rows.map((row) => {
    const classe = bucketOf(row.valeur_rendu, seuils);
    return {
      ...row,
      classe,
      couleur: classes[classe]?.couleur || classes[0]?.couleur || CHOROPLETH_RAMP[0],
      intensite: round(Math.min(1, Math.max(0, (Number(row.valeur_rendu) || 0) / maxValeur)), 3),
      rayon_relatif: round(Math.sqrt(Math.max(0, Number(row.valeur_rendu) || 0) / maxValeur), 3),
    };
  });
}

function seuilIsochrone(seuils) {
  const keys = ['isochrone_min', 'temps_max_min', 'trajet_max_min', 'temps_acces_max_min'];
  for (const key of keys) {
    const value = Number(seuils?.[key]);
    if (Number.isFinite(value) && value > 0) return [value];
  }
  return [];
}

function pointsReelsSecours(pointsReels) {
  return (Array.isArray(pointsReels) ? pointsReels : [])
    .filter((point) => Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lon)))
    .map((point) => ({
      id: point.id || 'point-osm',
      libelle: point.libelle || point.title || point.properties?.nom || point.id || 'Point OSM réel',
      lat: Number(point.lat),
      lon: Number(point.lon),
    }));
}

function pointsIsochrone(rows, bbox, pointsReels = []) {
  const centre = {
    id: 'centre-zone',
    libelle: 'Centre de la zone',
    lat: round((bbox[1] + bbox[3]) / 2, 5),
    lon: round((bbox[0] + bbox[2]) / 2, 5),
  };
  let cells = rows
    .filter((row) => Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lon)))
    .slice(0, MAX_TRAVEL_POINTS - 1)
    .map((row) => ({ id: row.id, libelle: row.libelle, lat: Number(row.lat), lon: Number(row.lon) }));
  if (cells.length < 1) cells = pointsReelsSecours(pointsReels).slice(0, MAX_TRAVEL_POINTS - 1);
  return [centre, ...cells];
}

function pointsTournee(rows, seuils, pointsReels = []) {
  const requested = Number(seuils?.points_max);
  const max = Math.max(2, Math.min(MAX_TRAVEL_POINTS, Number.isFinite(requested) && requested >= 2 ? Math.trunc(requested) : MAX_TRAVEL_POINTS));
  const ordered = rows.filter((row) => row.conforme !== false);
  const pool = ordered.length ? ordered : rows;
  let candidates = pool
    .filter((row) => Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lon)))
    .map((row) => ({ id: row.id, libelle: row.libelle, lat: Number(row.lat), lon: Number(row.lon) }));
  let secours = false;
  if (candidates.length < 2) {
    const secoursPoints = pointsReelsSecours(pointsReels);
    if (secoursPoints.length >= 2) {
      candidates = secoursPoints;
      secours = true;
    }
  }
  return {
    points: candidates.slice(0, max),
    candidats: candidates.length,
    maximum: max,
    tronque: candidates.length > max,
    ...(secours ? { source: 'points_osm_reels_lineaires' } : {}),
  };
}

/**
 * Exécute une simulation complète à partir de paramètres libres ou d'un cas.
 *
 * @param {object} input
 * @param {string} input.type               un des 42 types
 * @param {number[]} input.bbox             [w,s,e,n] résolue ou fournie
 * @param {object} [input.seuils]
 * @param {object} [input.filtres]
 * @param {string} [input.rendu]            un des 7 modes
 * @param {object} [input.couches]          résultats réels zone-flux par couche
 * @param {object} [input.wfs]              résultats réels wfs-zone par couche
 * @param {Function} [input.chargerVoyage]  async (pointsNets) => résultat zone-travel
 */
export async function runSimulationEngine(input = {}) {
  const type = String(input.type || '').trim();
  const recipe = SIMULATION_TYPES[type];
  const renduDemande = RENDER_MODES.includes(input.rendu) ? input.rendu : null;
  if (!recipe) {
    return {
      ok: false,
      statut: 'bloque',
      type: type || null,
      libelle: null,
      rendu: renduVide(renduDemande || 'tableau_classe'),
      score: null,
      blocages: [blocage('type_inconnu', 'simulation', `Type de simulation inconnu : ${type || '(vide)'}`, {
        typesAttendus: SIMULATION_TYPE_IDS.length,
        typesCouverts: SIMULATION_TYPE_IDS.length,
      })],
      sources: [],
      primitives: [],
      parametres: {},
    };
  }
  const renduMode = renduDemande || recipe.renduDefaut;
  const seuils = input.seuils && typeof input.seuils === 'object' ? input.seuils : {};
  const filtres = input.filtres && typeof input.filtres === 'object' ? input.filtres : {};
  const couches = input.couches && typeof input.couches === 'object' ? input.couches : {};
  const wfs = input.wfs && typeof input.wfs === 'object' ? input.wfs : {};
  const zones = input.zones && typeof input.zones === 'object' ? input.zones : {};
  const bbox = Array.isArray(input.bbox) ? input.bbox.map(Number) : [];
  const totalRequired = recipe.couches.length + (recipe.wfs?.length || 0) + (recipe.zones?.length || 0);
  const blocages = [];
  const mesureLe = typeof input.mesureLe === 'string' && input.mesureLe ? input.mesureLe : null;
  const parametres = {
    zone: input.zone || null,
    niveau: input.niveau || null,
    critere_score: input.critereScore || input.critere_score || null,
    seuils,
    filtres,
    rendu: renduMode,
  };
  const base = {
    ok: false,
    statut: 'bloque',
    type,
    libelle: recipe.libelle,
    rendu: renduVide(renduMode),
    score: null,
    primitives: recipe.primitives.slice(),
    criteres: recipe.criteres.map((c) => ({ ...c })),
    parametres,
    mesureLe,
    sources: sourcesResume(couches, wfs, zones, mesureLe),
    bbox: bbox.length === 4 && bbox.every(Number.isFinite) ? bbox : null,
  };
  const blocked = (items) => ({ ...base, blocages: items.map((entry, index) => ({ rang: index + 1, ...entry })) });

  if (recipe.sourceNonBranchee?.bloquant) {
    return blocked([blocage(
      'source_non_branchee',
      recipe.sourceNonBranchee.source,
      recipe.sourceNonBranchee.raison,
      {
        sourcesDemandees: 1,
        sourcesDisponibles: 0,
        sourcesManquantes: 1,
        objetsLus: 0,
        objetsRetenus: 0,
        seuils: Object.keys(seuils).length,
      },
    )]);
  }
  if (bbox.length !== 4 || !bbox.every(Number.isFinite) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) {
    return blocked([blocage('zone_non_resolue', 'zone', 'Zone sans bbox valide : fournissez bbox=w,s,e,n ou une zone géocodable.', {
      sourcesDemandees: totalRequired,
      sourcesDisponibles: 0,
      sourcesManquantes: totalRequired,
      objetsLus: 0,
      objetsRetenus: 0,
    })]);
  }
  let failedRequired = 0;
  for (const layer of recipe.couches) {
    const entry = couches[layer];
    const coucheVide = Boolean(entry && entry.ok !== false && !entry.blocked && entry.meta?.blocked && !(Array.isArray(entry.features) && entry.features.length));
    if (!entry || entry.ok === false || entry.blocked || coucheVide) {
      failedRequired += 1;
      const details = entry?.blocked || (coucheVide ? entry?.meta?.blocked : null) || {};
      blocages.push(blocage(
        (entry?.blocked || coucheVide) ? 'source_bloquee' : 'source_indisponible',
        `zone-flux:${layer}`,
        details.reason || details.erreur || (coucheVide
          ? `Couche réelle « ${layer} » vide : aucun objet localisé dans la bbox demandée.`
          : `Couche réelle « ${layer} » indisponible pour cette zone.`),
        {
          sourcesDemandees: totalRequired,
          sourcesDisponibles: totalRequired - failedRequired,
          sourcesManquantes: failedRequired,
          objetsLus: Number(details.objectsRead ?? 0),
          matched: details.matched != null ? Number(details.matched) : null,
          pages: Number(details.pages ?? 0),
          bytes: Number(details.bytes ?? 0),
          latencyMs: Number(details.latencyMs ?? 0),
          responseStatus: details.responseStatus ?? null,
        },
        preuveBlocage(details),
      ));
    }
  }
  for (const layer of recipe.wfs || []) {
    const entry = wfs[layer];
    if (!entry || entry.ok === false || entry.blocked) {
      failedRequired += 1;
      const details = entry?.blocked || {};
      blocages.push(blocage(
        entry?.blocked ? 'source_bloquee' : 'source_indisponible',
        `wfs-zone:${layer}`,
        details.reason || details.erreur || `Couche WFS réelle « ${layer} » indisponible pour cette zone.`,
        {
          sourcesDemandees: totalRequired,
          sourcesDisponibles: totalRequired - failedRequired,
          sourcesManquantes: failedRequired,
          objetsLus: Number(details.objectsRead ?? 0),
          matched: details.matched != null ? Number(details.matched) : null,
          pages: Number(details.pages ?? 0),
          bytes: Number(details.bytes ?? 0),
          latencyMs: Number(details.latencyMs ?? 0),
          responseStatus: details.responseStatus ?? null,
        },
        preuveBlocage(details),
      ));
    }
  }
  for (const layer of recipe.zones || []) {
    const entry = zones[layer];
    const features = entry && entry.ok !== false && !entry.blocked ? featuresDeZones(layer, entry) : [];
    const meta = entry?.meta || {};
    if (!entry || entry.ok === false || entry.blocked || !features.length) {
      failedRequired += 1;
      const details = entry?.blocked || {};
      const empty = entry && entry.ok !== false && !entry.blocked && !features.length;
      blocages.push(blocage(
        entry?.blocked ? 'source_bloquee' : 'source_indisponible',
        `zones:${layer}`,
        details.reason || details.erreur || (empty
          ? `Aucun objet réel de la couche publiée « ${layer} » dans la bbox demandée (${Number(meta.pointsTotal ?? 0)} objets dans la couche).`
          : `Couche publiée « ${layer} » indisponible pour cette zone.`),
        {
          sourcesDemandees: totalRequired,
          sourcesDisponibles: totalRequired - failedRequired,
          sourcesManquantes: failedRequired,
          objetsLus: Number(meta.pointsInBounds ?? meta.pointsTotal ?? 0),
          matched: details.matched != null ? Number(details.matched) : Number(meta.pointsInBounds ?? 0),
          pages: Number(meta.shards ?? details.pages ?? 0),
          bytes: Number(details.bytes ?? 0),
          latencyMs: Number(details.latencyMs ?? 0),
          responseStatus: details.responseStatus ?? null,
        },
      ));
    }
  }
  if (failedRequired > 0) return blocked(blocages);

  const featuresParCouche = {};
  for (const layer of recipe.couches) featuresParCouche[layer] = Array.isArray(couches[layer]?.features) ? couches[layer].features : [];
  for (const layer of recipe.wfs || []) featuresParCouche[layer] = Array.isArray(wfs[layer]?.features) ? wfs[layer].features : [];
  for (const layer of recipe.zones || []) featuresParCouche[layer] = featuresDeZones(layer, zones[layer]);

  const colonnes = colonnesMaille(filtres.maille);
  const grid = primitiveMaille(featuresParCouche, bbox, {
    colonnes,
    lignes: colonnes,
    extracteurs: EXTRACTEURS,
  });
  if (!grid.ok) {
    return blocked([blocage('maille_invalide', 'simulation', `Agrégation par maille impossible : ${grid.raison}`, {
      sourcesDemandees: totalRequired,
      sourcesDisponibles: totalRequired,
      sourcesManquantes: 0,
      objetsLus: 0,
      objetsRetenus: 0,
      cellules: 0,
    })]);
  }
  const occupied = grid.cellules.filter((cell) => cell.total > 0);
  if (!occupied.length) {
    return blocked([blocage('zone_vide', 'zone-flux', 'Aucun objet réel dans la bbox : la simulation ne produit pas de résultat inventé.', {
      sourcesDemandees: totalRequired,
      sourcesDisponibles: totalRequired,
      sourcesManquantes: 0,
      objetsLus: grid.totalFeatures,
      objetsRetenus: 0,
      cellules: grid.cellules.length,
      cellulesOccupees: 0,
    })]);
  }

  const scored = primitiveScore(occupied, recipe.criteres);
  const ranked = primitiveClassement(scored.items, { cle: 'score', ordre: 'desc' });
  const withSeuils = primitiveSeuils(ranked, seuils);
  let rows = withSeuils.items;
  const sourcesListe = sourcesResume(couches, wfs, zones, mesureLe);
  const poidsTotalMesures = Number(scored.poids_total) || 0;
  // Détail critère par critère : valeur mesurée, bornes, poids, sens, source
  // réelle datée ou raison + source manquante si rien n'est mesuré.
  const detailCriteres = (scored.criteres || []).map((crit) => {
    const meta = METRIQUES[crit.metrique] || { label: crit.metrique, unite: null };
    const couchesSource = SOURCE_METRIQUES[crit.metrique] || [];
    const sourcesCritere = sourcesListe
      .filter((src) => couchesSource.includes(src.couche) || couchesSource.includes(String(src.couche || '').replace(/^wfs:/, '')))
      .map((src) => ({
        couche: src.couche,
        source: src.source,
        endpoint: src.endpoint,
        license: src.license,
        consulteLe: src.consulteLe,
        cached: src.cached,
        objetsLus: src.objetsLus,
      }));
    const mesure = crit.mesure && crit.valeurs > 0;
    return {
      metrique: crit.metrique,
      libelle: meta.label,
      unite: meta.unite,
      poids: crit.poids,
      sens: crit.sens,
      mesure,
      valeurs: crit.valeurs,
      min: crit.min,
      max: crit.max,
      contribution: mesure && poidsTotalMesures > 0 ? round(crit.poids / poidsTotalMesures, 4) : 0,
      sources: sourcesCritere,
      ...(mesure ? {} : {
        non_mesure: {
          raison: 'aucune_valeur_mesuree',
          source_manquante: sourcesCritere.length
            ? `Aucune valeur exploitable mesurée sur la couche ${couchesSource.join(', ') || 'attendue'}`
            : `Aucune couche du cas ne fournit « ${crit.metrique} »`,
          explication: 'Ce critère ne pèse pas dans le score et n’est pas présenté comme une mesure.',
        },
      }),
    };
  });
  const criteresNonMesures = detailCriteres.filter((crit) => !crit.mesure).map((crit) => ({
    metrique: crit.metrique,
    libelle: crit.libelle,
    poids: crit.poids,
    raison: crit.non_mesure?.raison || 'aucune_valeur_mesuree',
    source_manquante: crit.non_mesure?.source_manquante || null,
  }));
  if (withSeuils.resume.appliques > 0 && !rows.some((row) => row.conforme !== false)) {
    // Au moins un seuil applicable et aucune maille ne le passe : on le dit
    // avec des chiffres, sans fabriquer de conformité. Sans seuil applicable
    // (aucune métrique mesurée), il n'y a rien à bloquer : le score porte sur
    // toutes les mailles.
    blocages.push(blocage('aucune_maille_conforme', 'seuils', 'Aucune maille réelle ne satisfait tous les seuils applicables.', {
      seuilsTestes: withSeuils.resume.testes,
      seuilsAppliques: withSeuils.resume.appliques,
      maillesTestees: withSeuils.resume.jauge,
      maillesConformes: withSeuils.resume.conformes,
      maillesEcartees: withSeuils.resume.ecartes,
    }));
  }

  const legende = construireLegende({ mode: renduMode, rows, recipe });
  const renderedRows = enrichirAvecClasses(valeursDeRendu(rows, recipe), legende);

  let voyage = null;
  let iso = null;
  let tournee = null;
  const needsIso = recipe.primitives.includes('isochrone');
  const needsTournee = recipe.primitives.includes('tournee');
  if (needsIso || needsTournee) {
    let points = [];
    let travelMeta = null;
    if (needsTournee) {
      const selection = pointsTournee(renderedRows, seuils, input.pointsReels);
      points = selection.points;
      if (selection.tronque) {
        blocages.push(blocage('plafond_tournee', 'zone-travel', `Tournée limitée à ${selection.maximum} points réels sur ${selection.candidats} candidats (plafond matrice).`, {
          candidats: selection.candidats,
          retenus: selection.points.length,
          maximum: selection.maximum,
          tronque: true,
        }));
      }
    } else {
      points = pointsIsochrone(renderedRows, bbox, input.pointsReels);
    }
    if (points.length < 2) {
      blocages.push(blocage('points_insuffisants', 'zone-flux', 'Moins de deux mailles localisées : la primitive de trajet ne peut pas être calculée.', {
        candidats: renderedRows.length,
        retenus: points.length,
        minimum: 2,
      }));
      return blocked(blocages);
    }
    if (typeof input.chargerVoyage !== 'function') {
      return blocked([...blocages, blocage('matrice_trajet_indisponible', 'zone-travel', 'Aucune matrice de trajet réelle fournie pour cette simulation.', {
        points: points.length,
        maximum: MAX_TRAVEL_POINTS,
        paires: points.length * (points.length - 1),
      })]);
    }
    let matrixResult;
    try {
      matrixResult = await input.chargerVoyage(points.map((point) => ({ lon: point.lon, lat: point.lat, id: point.id, libelle: point.libelle })));
    } catch (error) {
      matrixResult = { ok: false, error: String(error?.message || error) };
    }
    if (!matrixResult || matrixResult.ok === false) {
      const details = matrixResult?.blocked || {};
      return blocked([...blocages, blocage('matrice_trajet_bloquee', 'zone-travel', details.reason || matrixResult?.error || 'Route zone-travel indisponible pour calculer la matrice réelle.', {
        points: points.length,
        maximum: MAX_TRAVEL_POINTS,
        objetsLus: Number(details.objectsRead ?? 0),
        pages: Number(details.pages ?? 0),
        bytes: Number(details.bytes ?? 0),
        latencyMs: Number(details.latencyMs ?? 0),
        responseStatus: details.responseStatus ?? null,
      })]);
    }
    travelMeta = {
      source: matrixResult.source?.name || 'API de trajet ATLAS (zone-travel)',
      endpoint: matrixResult.source?.endpoint || null,
      license: matrixResult.source?.license || null,
      matrixMethod: matrixResult.matrixMethod || null,
      points: points.length,
      paires: matrixResult.pairs ?? points.length * (points.length - 1),
      bytes: Number(matrixResult.bytes ?? 0),
      latencyMs: Number(matrixResult.latencyMs ?? 0),
      cached: Boolean(matrixResult.cached),
    };
    voyage = { ...travelMeta, points: matrixResult.points || points };
    if (needsIso) {
      const isoResult = primitiveIsochrone({
        points,
        matrix: matrixResult.matrix,
        seuilsMinutes: seuilIsochrone(seuils),
      });
      if (!isoResult.ok) {
        return blocked([...blocages, blocage('matrice_trajet_invalide', 'zone-travel', `Matrice réelle inutilisable : ${isoResult.raison}`, {
          points: points.length,
          maximum: MAX_TRAVEL_POINTS,
          objetsLus: points.length,
        })]);
      }
      iso = isoResult;
      iso.source = travelMeta.source;
      iso.licence = travelMeta.license;
    }
    if (needsTournee) {
      const tourResult = primitiveTournee({ points, matrix: matrixResult.matrix });
      if (!tourResult.ok) {
        return blocked([...blocages, blocage('matrice_trajet_invalide', 'zone-travel', `Matrice réelle inutilisable : ${tourResult.raison}`, {
          points: points.length,
          maximum: MAX_TRAVEL_POINTS,
          objetsLus: points.length,
        })]);
      }
      tournee = { ...tourResult, source: travelMeta.source, licence: travelMeta.license, matrixMethod: travelMeta.matrixMethod };
    }
  }
  if (blocksBlocking(blocages)) return blocked(blocages);

  let reseau = null;
  if (recipe.primitives.includes('reseau')) {
    const nodes = renderedRows.slice(0, 12).map((row) => ({
      id: row.id,
      libelle: row.libelle,
      lat: row.lat,
      lon: row.lon,
      valeur: row.valeur_rendu,
      rang: row.rang,
    }));
    reseau = primitiveReseau(nodes, { k: 2 });
  }

  const cellules = renderedRows.map((row) => ({
    id: row.id,
    libelle: row.libelle,
    rang: row.rang,
    bbox: row.bbox,
    lat: row.lat,
    lon: row.lon,
    valeur: row.valeur_rendu,
    score: row.score,
    classe: row.classe,
    couleur: row.couleur,
    intensite: row.intensite,
    rayon_relatif: row.rayon_relatif,
    conforme: row.conforme === true ? true : row.conforme === false ? false : null,
    metriques: row.metriques,
    notes_criteres: row.scores_criteres || {},
    exemples: row.exemples,
  }));

  const tableau = construireTableau(renderedRows, recipe, renduMode);
  const rendu = {
    mode: renduMode,
    legende,
    metrique: legende.metrique,
    unite: legende.unite,
    cellules,
    cercles: renduMode === 'cercles'
      ? cellules.map((cell) => ({
        id: cell.id,
        libelle: cell.libelle,
        lat: cell.lat,
        lon: cell.lon,
        valeur: cell.valeur,
        score: cell.score,
        rang: cell.rang,
        rayon_relatif: cell.rayon_relatif,
        couleur: cell.couleur,
        conforme: cell.conforme,
      }))
      : [],
    isochrones: renduMode === 'isochrones' ? iso : null,
    reseau: renduMode === 'reseau' ? reseau : null,
    tournee: renduMode === 'tournee' ? tournee : null,
    tableau,
    seuils: withSeuils.resume,
  };
  if (renduMode === 'isochrones' && !rendu.isochrones) {
    rendu.isochrones = {
      ok: false,
      raison: 'primitive_isochrone_non_demandee',
      centre: null,
      anneaux: [],
      points: [],
    };
  }

  const conformiteMesuree = withSeuils.resume.appliques > 0;
  const conformes = conformiteMesuree ? renderedRows.filter((row) => row.conforme === true) : [];
  const conformesCount = conformiteMesuree ? conformes.length : null;
  const baseScore = conformes.length ? conformes : renderedRows;
  const scoreMoyen = baseScore.reduce((sum, row) => sum + (Number(row.score) || 0), 0) / Math.max(1, baseScore.length);
  const totalMetriques = {};
  for (const cell of occupied) {
    for (const [key, value] of Object.entries(cell.metriques || {})) {
      if (!Number.isFinite(Number(value))) continue;
      if (!totalMetriques[key]) totalMetriques[key] = { total: 0, max: null };
      totalMetriques[key].total += Number(value);
      totalMetriques[key].max = totalMetriques[key].max == null ? Number(value) : Math.max(totalMetriques[key].max, Number(value));
    }
  }
  for (const entry of Object.values(totalMetriques)) entry.total = round(entry.total, 2);

  return {
    ...base,
    ok: true,
    statut: 'resultat',
    mesureLe,
    rendu,
    score: {
      global: round(scoreMoyen, 1),
      max: round(Math.max(...renderedRows.map((row) => Number(row.score) || 0)), 1),
      min: round(Math.min(...renderedRows.map((row) => Number(row.score) || 0)), 1),
      mailles: renderedRows.length,
      conformes: conformesCount,
      methode: 'moyenne des scores par maille ; chaque score = Σ(poids × note du critère / 100) / Σ(poids des critères mesurés sur la maille) × 100, notes normalisées min-max sur les mailles réelles',
      mesureLe,
      criteres: detailCriteres,
      poids_total_mesures: poidsTotalMesures,
      non_mesures: criteresNonMesures,
      conformite: {
        statut: withSeuils.resume.statut,
        mesuree: conformiteMesuree,
        testes: withSeuils.resume.testes,
        appliques: withSeuils.resume.appliques,
        conformes: conformesCount,
        jauge: withSeuils.resume.jauge,
        non_applicables: withSeuils.resume.non_applicables || [],
        libelle: conformiteMesuree
          ? `${conformesCount}/${withSeuils.resume.jauge} maille(s) conforme(s) aux ${withSeuils.resume.appliques} seuil(s) mesurable(s) sur ${withSeuils.resume.testes}`
          : `Conformité non mesurée : aucune des ${withSeuils.resume.testes} contrainte(s) chiffrée(s) du cas n’est mesurable avec les sources disponibles ; le score porte sur les ${renderedRows.length} maille(s) réelles, sans seuil écarté.`,
      },
      recalcul: {
        formule: 'score global = moyenne des scores des mailles (mailles conformes si au moins un seuil est applicable et qu’une maille est conforme, sinon toutes les mailles occupées) ; score d’une maille = Σ(poids × note_critère / 100) / Σ(poids des critères mesurés sur cette maille) × 100 ; note_critère = (valeur − min) / (max − min) × 100, inversée si sens = min',
        mailles_base: baseScore.length,
        poids_total_mesures: poidsTotalMesures,
      },
    },
    totaux: {
      objetsLus: grid.totalFeatures,
      objetsHorsBbox: Object.values(grid.horsBbox).reduce((sum, n) => sum + n, 0),
      mailles: grid.cellules.length,
      maillesOccupees: occupied.length,
      maillesRetenues: conformesCount,
      seuils: withSeuils.resume,
      metriques: totalMetriques,
    },
    tableau,
    reseau: recipe.primitives.includes('reseau') ? reseau : null,
    isochrones: iso,
    tournee,
    voyage,
    sources: sourcesListe.concat(voyage ? [{
      couche: 'zone-travel',
      type: 'zone-travel',
      ok: true,
      objets: voyage.points,
      objetsLus: voyage.points,
      pages: 1,
      bytes: voyage.bytes,
      fallback: false,
      source: voyage.source,
      endpoint: voyage.endpoint,
      license: voyage.license,
    }] : []),
    blocages: blocages.map((entry, index) => ({ rang: index + 1, ...entry })),
  };
}

function blocksBlocking(blocages) {
  return Array.isArray(blocages) && blocages.some((entry) => entry.code !== 'plafond_tournee' && entry.code !== 'aucune_maille_conforme');
}

/**
 * Australie (AU) — pays n°6 : ce que les sources citables publient, et où le
 * poser sur le globe.
 *
 * Règle du projet : une donnée localisable est toujours posée sur la carte.
 * Les sources australiennes retenues (ASIC Company Dataset, ABN Bulk Extract,
 * fiche ABN Lookup, ASIC Gazette) ne publient aucune coordonnée : le point est
 * donc **dérivé de la forme du pays** (Natural Earth, `countries.json`), et la
 * fiche le dit. Aucun point n'est inventé, aucune coordonnée n'est supposée.
 *
 * Le tableau des sources vient de la chaîne documentaire signée (`chain/AU`) :
 * 30 sources testées, 28 citables, AU-S03 et AU-S13 interdites de citation.
 */
import { msg } from '../../i18n/marker.js';
import sourceTable from './au-sources.json' with { type: 'json' };

export const AU_LAYER_PANEL_GROUP = msg('Australie — registre et données');
export const AU_LAYER_PANEL_ORDER = 75;

/** Dates et volumes mesurés le 2026-12-09 par la chaîne AU. */
export const AU_CHECKED_ON = sourceTable.checked_on;

/** Fin du re-test : 01:03:23Z pour les sondes, 01:07:20Z pour la s 1274. */
export const AU_MEASURED_AT = '2026-12-09T01:07:20Z';
export const AU_MEASURED_AT_MS = Date.parse(AU_MEASURED_AT);

/** Sources dont aucun fait ne peut être cité (maillon 2). */
export const AU_FORBIDDEN_SOURCE_IDS = Object.freeze(['AU-S03', 'AU-S13']);

/**
 * Points dérivés de la forme du pays. Valeurs calculées sur les 19 anneaux de
 * la géométrie Natural Earth `AUS` (coordonnées ×1000, delta-encodées) : le
 * test `policy.test.mjs` refait le calcul et refuse un écart.
 */
export const AU_ANCHORS = Object.freeze({
  'country-centre': Object.freeze({
    lat: -24.90115883895581,
    lon: 129.95072821841464,
    label: msg('centre du pays (moyenne des surfaces Natural Earth)'),
  }),
  'mainland-centre': Object.freeze({
    lat: -25.502929754037623,
    lon: 133.6020203876701,
    label: msg('centre de la masse continentale (plus grand anneau Natural Earth)'),
  }),
  'bbox-centre': Object.freeze({
    lat: -27.1645,
    lon: 133.275,
    label: msg('centre de la boîte englobante du pays (Natural Earth)'),
  }),
});

/** Cadences réellement publiées. Aucune autre n'est écrite nulle part. */
export const AU_CADENCES = Object.freeze({
  'weekly-tuesday': msg('hebdomadaire (mardi)'),
  'not-published': msg('non publiée (fiche consultée à la demande)'),
});

/**
 * Quatre couches : trois jeux de données et une publication légale. Chaque
 * couche porte l'ancre qui la distingue des autres sur la carte ; le choix est
 * documenté, pas décoratif.
 */
export const AU_LAYER_SPECS = Object.freeze([
  Object.freeze({
    id: 'au-asic-companies',
    name: 'ASIC — sociétés (jeu en masse)',
    icon: '▦',
    anchor: 'country-centre',
    cadence: 'weekly-tuesday',
    licence: 'CC BY 3.0 AU',
    attribution: 'ASIC Company Dataset — CC BY 3.0 AU, ASIC',
    sourceIds: Object.freeze(['AU-S22', 'AU-S23', 'AU-S24']),
    metrics: Object.freeze([
      Object.freeze({ label: msg('lignes du fichier'), value: 4_468_610 }),
      Object.freeze({ label: msg('ACN renseignés et valides'), value: 4_468_610 }),
      Object.freeze({ label: msg('ABN renseignés et valides'), value: 2_759_312 }),
      Object.freeze({ label: msg('colonnes'), value: 15 }),
    ]),
    sizes: Object.freeze({
      csvOctets: 401_762_684,
      zipOctets: 79_509_098,
      fichier: 'company_202612',
    }),
    lastPublication: '2026-12-08',
    knownSince: msg('mise à jour hebdomadaire chaque mardi depuis le 2018-08-07'),
    limits: Object.freeze([
      'adresse, dirigeants, capital et actionnariat absents du fichier',
      'aucune recherche par entreprise sans navigateur',
      '4 468 610 compte les lignes du fichier ASIC, pas le volume du registre ABN',
    ]),
  }),
  Object.freeze({
    id: 'au-abn-bulk',
    name: 'ABN — extrait en masse',
    icon: '▤',
    anchor: 'mainland-centre',
    cadence: 'weekly-tuesday',
    licence: 'CC BY 3.0 AU',
    attribution: 'ABN Bulk Extract — CC BY 3.0 AU, ABR/ATO',
    sourceIds: Object.freeze(['AU-S18', 'AU-S20', 'AU-S21']),
    metrics: Object.freeze([
      Object.freeze({ label: msg('archives ZIP'), value: 2 }),
    ]),
    sizes: Object.freeze({
      zip1Octets: 502_737_384,
      zip2Octets: 502_491_387,
      fichier: 'public_split_1_10.zip',
    }),
    lastPublication: '2026-12-08',
    knownSince: msg('« published weekly » (notice ABR)'),
    limits: Object.freeze([
      'contenu XML jamais ouvert : champs, qualité et fraîcheur inconnus',
      'volume du registre ABN non compté',
      'API JSON refusée sans GUID réel',
    ]),
  }),
  Object.freeze({
    id: 'au-abn-lookup',
    name: 'ABN Lookup — fiche par entreprise',
    icon: '◉',
    anchor: 'bbox-centre',
    cadence: 'not-published',
    licence: 'page publique, réutilisation non déclarée',
    attribution: 'ABN Lookup — Australian Business Register (ATO)',
    sourceIds: Object.freeze(['AU-S14', 'AU-S15', 'AU-S16', 'AU-S17']),
    metrics: Object.freeze([
      Object.freeze({ label: msg('fiche lue sans navigateur'), value: 1 }),
    ]),
    sizes: Object.freeze({ htmlOctets: 16_674 }),
    lastPublication: null,
    knownSince: msg('fiche consultée le 2026-12-09'),
    entity: Object.freeze({
      name: 'BHP GROUP LIMITED',
      abn: '49 004 028 077',
      activeSince: '1999-11-01',
      status: 'actif',
    }),
    limits: Object.freeze([
      'une seule fiche lue : ce n’est pas une recherche par entreprise',
      'aucun export ni API sans GUID',
      'la page ne publie pas de coordonnée',
    ]),
  }),
  Object.freeze({
    id: 'au-asic-gazette',
    name: 'ASIC Gazette — avis hebdomadaires',
    icon: '▣',
    anchor: 'country-centre',
    cadence: 'weekly-tuesday',
    licence: 'tous droits réservés — consultation seulement',
    attribution: 'ASIC Gazette — ASIC (Commonwealth of Australia Gazette)',
    sourceIds: Object.freeze(['AU-S11', 'AU-S12']),
    metrics: Object.freeze([
      Object.freeze({ label: msg('pages du PDF A44/26'), value: 26 }),
    ]),
    sizes: Object.freeze({ pdfOctets: 6_685_446 }),
    // A44/26 date le 2026-11-04 (un mercredi) : c'est l'exemplaire lu, pas
    // une date de publication hebdomadaire. La cadence reste celle du mardi.
    lastPublication: null,
    issue: msg('A44/26, 4 novembre 2026'),
    knownSince: msg('gazette du mardi, hors jours fériés'),
    limits: Object.freeze([
      'réutilisation interdite : aucun avis n’est ingéré',
      'contenu des avis publiés non atteint (202 sans corps)',
      'beaucoup d’avis sont passés à publishednotices.asic.gov.au',
    ]),
  }),
]);

/** Les huit points non testés du dossier, écrits ici pour être visibles. */
export const AU_UNTESTED_LIMITS = Object.freeze([
  'Portail bêta ASIC : jamais exécuté dans un navigateur ; la coquille JS ne prouve aucune donnée.',
  'ASIC Connect : contenu inconnu, refus Cloudflare (403) non contourné.',
  'Avis publiés : contenu inconnu, réponse 202 sans corps.',
  'Contenu XML de l’extrait ABN : jamais ouvert ; ni champs, ni qualité, ni fraîcheur.',
  'API ABN avec un GUID réel : seul le refus sans GUID a été mesuré.',
  'Extraits ASIC payants : ni achetés, ni testés.',
  'Noms commerciaux (business names) : hors périmètre, non testés.',
  'Données personnelles : Privacy Act 1988 non traité ; aucun dirigeant, aucune personne physique.',
]);

/** Interdiction d’écriture sur les personnes physiques (Privacy Act 1988). */
export const AU_PERSONAL_DATA_BAN =
  'Interdit d’écriture : Privacy Act 1988 non traité, aucune personne physique.';

export const AU_ATTRIBUTION =
  'ASIC Company Dataset et ABN Bulk Extract — CC BY 3.0 AU ; attribution visible à l’ASIC et à l’ABR/ATO.';

/** Une source de la chaîne par son id, ou null : rien n’est inventé. */
export function auSource(id) {
  return (
    sourceTable.sources.find((source) => source.id === String(id || '')) || null
  );
}

/** Les 28 ids citables : la liste que le dossier autorise. */
export function auCitableSourceIds() {
  return sourceTable.sources
    .filter((source) => source.citation === 'cited' || source.citation === 'usable-not-cited')
    .map((source) => source.id);
}

/** Les ids interdits de citation, dans l’ordre du dossier. */
export function auForbiddenSourceIds() {
  return sourceTable.sources
    .filter((source) => source.citation === 'forbidden')
    .map((source) => source.id);
}

/** Vrai seulement pour une source citable et réellement citée par un fait. */
export function isAuCitationAllowed(id) {
  const source = auSource(id);
  return Boolean(source) && source.citation !== 'forbidden' && source.citation !== 'not-cited';
}

/** Libellé de cadence : seule la table ci-dessus fait foi. */
export function auCadenceLabel(cadence) {
  return AU_CADENCES[cadence] || AU_CADENCES['not-published'];
}

/** Le point dérivé d’une couche, avec sa raison lisible. */
export function auLayerPoint(spec) {
  const anchor = AU_ANCHORS[spec.anchor];
  if (!anchor) throw new Error(`Ancre AU inconnue : ${spec.anchor}`);
  return {
    id: spec.id,
    lat: anchor.lat,
    lon: anchor.lon,
    derived: true,
    derivation: anchor.label,
    coordinatePublished: false,
  };
}

/**
 * La fiche d’une couche : ce que la source dit, sa licence, sa cadence, ce
 * qu’elle ne prouve pas, et pourquoi son point est dérivé.
 */
export function auLayerFiche(spec) {
  const point = auLayerPoint(spec);
  const sources = spec.sourceIds.map(auSource).filter(Boolean);
  const claims = [...new Set(sources.flatMap((source) => source.claim_ids))];
  return {
    id: spec.id,
    country: 'AU',
    countryNumber: 6,
    state: 'documented',
    title: spec.name,
    point,
    cadence: auCadenceLabel(spec.cadence),
    cadenceKey: spec.cadence,
    lastPublication: spec.lastPublication,
    issue: spec.issue || null,
    knownSince: spec.knownSince,
    licence: spec.licence,
    attribution: spec.attribution,
    sources: sources.map((source) => ({
      id: source.id,
      name: source.name,
      operator: source.operator,
      url: source.url,
      http: source.http,
      checkedAt: source.checked_at,
      licence: source.licence,
      citation: source.citation,
    })),
    claims,
    metrics: spec.metrics,
    sizes: spec.sizes,
    limits: spec.limits,
    untested: AU_UNTESTED_LIMITS,
    forbiddenCitations: AU_FORBIDDEN_SOURCE_IDS,
    personalDataBan: AU_PERSONAL_DATA_BAN,
    attributionNotice: AU_ATTRIBUTION,
  };
}

/**
 * La ligne d'information du panneau : ce qu'un utilisateur cherche quand une
 * couche le surprend — licence, cadence, dérivation, limites, interdits.
 * Elle est construite ici, pas dans le rendu, pour rester testable.
 */
export function auRowInfo(spec) {
  const fiche = auLayerFiche(spec);
  const limits = AU_UNTESTED_LIMITS.map(
    (limit, index) => `${index + 1}) ${limit}`,
  ).join(' ');
  return [
    msg('Licence'),
    spec.licence,
    msg('Cadence'),
    fiche.cadence,
    msg('Point dérivé'),
    fiche.point.derivation,
    `${AU_UNTESTED_LIMITS.length} ${msg('points non testés')}`,
    limits,
    msg('Interdites de citation'),
    AU_FORBIDDEN_SOURCE_IDS.join(', '),
    AU_PERSONAL_DATA_BAN,
    AU_ATTRIBUTION,
  ].join(' · ');
}

/** Toutes les fiches, dans l’ordre du panneau. */
export function auLayerFiches() {
  return AU_LAYER_SPECS.map(auLayerFiche);
}

/** Résumé vérifiable par les tests et le registre. */
export function auSummary() {
  return {
    layers: AU_LAYER_SPECS.length,
    points: AU_LAYER_SPECS.length,
    derivedPoints: AU_LAYER_SPECS.filter((spec) => AU_ANCHORS[spec.anchor]).length,
    citedSources: sourceTable.sources.filter((source) => source.citation === 'cited').length,
    citableSources: auCitableSourceIds().length,
    forbiddenSources: auForbiddenSourceIds().length,
    untestedLimits: AU_UNTESTED_LIMITS.length,
    cadences: [...new Set(AU_LAYER_SPECS.map((spec) => auCadenceLabel(spec.cadence)))],
  };
}

/**
 * Australie — la géographie réelle : États et territoires, grandes villes,
 * mines et gisements, et la sélection des ports.
 *
 * Chaque objet est lu sur le disque, jamais saisi : les paquets de
 * `src/data/local_data/australia/` sont fabriqués par
 * `scripts/build-australia-geography.mjs` à partir de sources déjà validées.
 *
 *   - États et territoires : Natural Earth admin-1, découpé sur l'Australie
 *     par le script (domaine public).
 *   - Villes : Natural Earth populated places, points réels et `pop_max`
 *     (domaine public).
 *   - Mines : USGS MRDS, points natifs et `commod1` (domaine public américain).
 *   - Ports : **sélection** de la couche « Ports mondiaux » (`world-ports`) —
 *     même jeu de données, même lecteur ; seule la règle de sélection est ici.
 *
 * Ce module est pur : ni Cesium, ni réseau. Il décrit les couches, charge
 * leurs paquets, et filtre les ports. Les couches dessinées sont dans
 * `index.js`.
 */
import { loadBundledJson } from '../../data/bundledJson.js';
import { containsAnchor, decodeRing } from '../../data/adminBoundaries.js';
import { msg } from '../../i18n/marker.js';
import { AU_FORBIDDEN_SOURCE_IDS, AU_PERSONAL_DATA_BAN } from './policy.js';

export const AU_GEO_PANEL_GROUP = msg('Australie — géographie réelle');
export const AU_GEO_PANEL_ORDER = 74;

/** Seuil de population des villes, écrit dans la fiche et dans le paquet. */
export const AU_CITY_POPULATION_THRESHOLD = 100_000;

/** La couche dont les ports sont une sélection : une seule donnée. */
export const AU_PORTS_PARENT_LAYER = 'world-ports';

/**
 * Tolérance du filtre des ports : le World Port Index publie le point du port,
 * parfois à quelques kilomètres au large. 30 km couvrent une rade sans
 * attraper la côte de la Papouasie, distante de plus de 100 km.
 */
export const AU_PORT_COAST_TOLERANCE_KM = 30;

const PACKS = Object.freeze({
  states: new URL(
    '../../data/local_data/australia/states.json',
    import.meta.url,
  ),
  cities: new URL(
    '../../data/local_data/australia/cities.json',
    import.meta.url,
  ),
  mines: new URL(
    '../../data/local_data/australia/mines.json',
    import.meta.url,
  ),
  countries: new URL(
    '../../data/local_data/natural_earth/countries.json',
    import.meta.url,
  ),
});

/**
 * Les quatre couches. `shape` dit la forme dessinée ; `renders` ne liste que
 * les rendus que le front sait déjà afficher (voir `src/app/renderModes.js`).
 */
export const AU_GEO_SPECS = Object.freeze([
  Object.freeze({
    id: 'au-states',
    name: msg('Australie — États et territoires'),
    icon: '▧',
    kind: 'states',
    shape: msg('aires (polygones des unités)'),
    unit: msg('unités'),
    renders: Object.freeze([
      Object.freeze({
        mode: msg('Aires pleines'),
        ajoute: msg('la forme et la superficie de chaque unité'),
        trahit: msg('le relief et l’occupation du sol'),
      }),
    ]),
    licence: 'Domaine public (Natural Earth)',
    attribution: 'Natural Earth 1:10m admin-1 — domaine public',
    source: Object.freeze({
      name: 'Natural Earth admin-1',
      url: 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/',
    }),
    cadence: 'static-edition',
    limits: Object.freeze([
      msg('frontières Natural Earth, pas un arrêté officiel au mètre près'),
      msg('les trois îles éloignées du pack sont écartées : Ashmore et Cartier, Lord Howe, Macquarie'),
      msg('la superficie est calculée sur la sphère à partir des anneaux, pas publiée par un institut'),
    ]),
    untested: Object.freeze([
      msg('la découpe n’est pas comparée aux limites cadastrales officielles'),
      msg('aucune donnée de population, de capitale ou de gouvernement par unité'),
    ]),
  }),
  Object.freeze({
    id: 'au-cities',
    name: msg('Australie — grandes villes'),
    icon: '◍',
    kind: 'cities',
    shape: msg('points réels, taille selon la population'),
    unit: msg('villes'),
    renders: Object.freeze([
      Object.freeze({
        mode: msg('Points'),
        ajoute: msg('la position publiée de chaque ville'),
        trahit: msg('l’étendue urbaine : un point ne fait pas une agglomération'),
      }),
      Object.freeze({
        mode: msg('Taille selon une valeur'),
        ajoute: msg('la population de l’agglomération'),
        trahit: msg('une grande ville couvre ses voisines proches'),
      }),
    ]),
    licence: 'Domaine public (Natural Earth)',
    attribution: 'Natural Earth 1:10m populated places — domaine public',
    source: Object.freeze({
      name: 'Natural Earth populated places',
      url: 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/',
    }),
    cadence: 'static-edition',
    limits: Object.freeze([
      msg('la population est `pop_max` Natural Earth : une estimation d’agglomération, pas un recensement'),
      msg('le seuil est 100 000 habitants ; les villes sous le seuil ne sont pas dessinées'),
      msg('aucune limite municipale n’est dessinée'),
    ]),
    untested: Object.freeze([
      msg('les populations ne sont pas vérifiées ville par ville contre l’ABS'),
      msg('l’année de chaque estimation n’est pas publiée dans ce paquet'),
    ]),
  }),
  Object.freeze({
    id: 'au-mines',
    name: msg('Australie — mines et gisements'),
    icon: '◆',
    kind: 'mines',
    shape: msg('points réels, coordonnées publiées par la source'),
    unit: msg('sites'),
    renders: Object.freeze([
      Object.freeze({
        mode: msg('Points'),
        ajoute: msg('la position et le minerai de chaque site'),
        trahit: msg('la taille du gisement et son état d’exploitation'),
      }),
    ]),
    licence: 'Domaine public américain (USGS)',
    attribution: 'USGS MRDS — domaine public américain',
    source: Object.freeze({
      name: 'USGS Mineral Resources Data System (MRDS)',
      url: 'https://mrdata.usgs.gov/mrds/',
    }),
    cadence: 'dated-extract',
    limits: Object.freeze([
      msg('MRDS mélange gisements, mines et usines : le nom du site le dit, pas la couche'),
      msg('le minerai est `commod1`, le premier publié ; les autres sont dans la fiche du site'),
      msg('un site sans coordonnée n’est pas dessiné, et n’est pas déplacé'),
    ]),
    untested: Object.freeze([
      msg('aucun site n’est vérifié sur le terrain'),
      msg('la fraîcheur de chaque fiche MRDS n’est pas publiée dans cet extrait'),
    ]),
  }),
  Object.freeze({
    id: 'au-ports',
    name: msg('Australie — ports (sélection)'),
    icon: '⚓',
    kind: 'ports',
    shape: msg('points réels, sélection de la couche Ports mondiaux'),
    unit: msg('ports'),
    selectionOf: AU_PORTS_PARENT_LAYER,
    renders: Object.freeze([
      Object.freeze({
        mode: msg('Points'),
        ajoute: msg('la position publiée du port'),
        trahit: msg('les installations et les quais, que le World Port Index ne publie pas'),
      }),
    ]),
    licence: 'Domaine public (NGA)',
    attribution: 'World Port Index (Pub. 150), NGA — domaine public',
    source: Object.freeze({
      name: 'World Port Index (Pub. 150), NGA',
      url: 'https://msi.nga.mil/Publications/WPI',
    }),
    cadence: 'on-demand',
    limits: Object.freeze([
      msg('sélection de la couche Ports mondiaux (world-ports) : ce n’est pas un second jeu de données'),
      msg('le World Port Index ne publie pas de pays : la sélection est géométrique, à 30 km des côtes'),
      msg('un port sans coordonnée publiée n’est pas dessiné'),
    ]),
    untested: Object.freeze([
      msg('la sélection n’est pas comparée à une liste officielle de ports australiens'),
      msg('aucune donnée de trafic, de tirant d’eau ou d’équipement'),
    ]),
  }),
]);

/** Le libellé de cadence de chaque source : aucune cadence inventée. */
export const AU_GEO_CADENCES = Object.freeze({
  'static-edition': msg('édition figée : aucune cadence de mise à jour publiée'),
  'dated-extract': msg('aucune cadence publiée (extrait daté)'),
  'on-demand': msg('non publiée (service NGA interrogé à la demande)'),
});

export function auGeoSpec(id) {
  return AU_GEO_SPECS.find((spec) => spec.id === id) || null;
}

export function auGeoLayerCadence(spec) {
  return AU_GEO_CADENCES[spec?.cadence] || AU_GEO_CADENCES['static-edition'];
}

const loaded = new Map();

/** Charge un paquet une fois ; un échec n'est pas mémorisé. */
export async function loadAuPack(kind, { loadPack = loadBundledJson } = {}) {
  const url = PACKS[kind];
  if (!url) throw new Error(`paquet AU inconnu : ${kind}`);
  if (loaded.has(kind)) return loaded.get(kind);
  const pack = await loadPack(url);
  loaded.set(kind, pack);
  return pack;
}

/** Pour les tests : oublie les paquets déjà lus. */
export function resetAuPacks() {
  loaded.clear();
}

/** Les polygones décodés de l'Australie (Natural Earth admin-0). */
export async function australiaPolygons({ loadPack = loadBundledJson } = {}) {
  const pack = await loadAuPack('countries', { loadPack });
  const feature = (pack.features || []).find((entry) => entry.iso === 'AUS');
  if (!feature) throw new Error('géométrie AUS absente du pack Natural Earth');
  const decimals = pack.meta?.decimals ?? 3;
  return feature.polygons.map((poly) =>
    poly.map((ring) =>
      Array.isArray(ring[0]) ? ring : decodeRing(ring, decimals),
    ),
  );
}

const EARTH_RADIUS_KM = 6371;
const toRad = (value) => (value * Math.PI) / 180;

/** Distance d'un point à un segment, dans un plan local en kilomètres. */
export function pointToSegmentKm(lat, lon, a, b) {
  const lat0 = toRad(lat);
  const kmPerLon = 111.32 * Math.max(0.01, Math.cos(lat0));
  const kmPerLat = 110.57;
  const px = (lon - lon) * kmPerLon;
  const py = 0;
  const ax = (a[0] - lon) * kmPerLon;
  const ay = (a[1] - lat) * kmPerLat;
  const bx = (b[0] - lon) * kmPerLon;
  const by = (b[1] - lat) * kmPerLat;
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Distance du point au bord d'un pays, 0 quand il est dedans. */
export function distanceToCountryKm(polygons, lat, lon) {
  if (containsAnchor(polygons, lat, lon)) return 0;
  let best = Infinity;
  for (const part of polygons || []) {
    for (const ring of part) {
      for (let i = 0; i < ring.length; i += 1) {
        const distance = pointToSegmentKm(
          lat,
          lon,
          ring[i],
          ring[(i + 1) % ring.length],
        );
        if (distance < best) best = distance;
      }
    }
  }
  return best;
}

/**
 * La sélection australienne des ports : le point du World Port Index tombe
 * dans la forme du pays, ou à moins de `toleranceKm` de sa côte. Un point sans
 * position n'est jamais dessiné.
 *
 * @param {Array<{lat:number, lon:number}>} points les ports de la couche
 *   `world-ports`, tels que son lecteur les rend
 * @param {Array} polygons la forme Natural Earth de l'Australie
 * @param {{toleranceKm?: number}} [options]
 */
export function selectAustralianPorts(
  points,
  polygons,
  { toleranceKm = AU_PORT_COAST_TOLERANCE_KM } = {},
) {
  const kept = [];
  const dropped = [];
  for (const point of points || []) {
    const lat = Number(point?.lat);
    const lon = Number(point?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      dropped.push(point);
      continue;
    }
    const distanceKm = distanceToCountryKm(polygons, lat, lon);
    if (distanceKm <= toleranceKm) kept.push({ ...point, distanceKm });
    else dropped.push(point);
  }
  return { points: kept, dropped, keptCount: kept.length };
}

/** Les totaux d'un paquet, relus sur le disque : aucun chiffre saisi. */
export function auPackFacts(kind, pack) {
  if (kind === 'states') {
    const units = pack.units || [];
    const polygons = units.reduce(
      (sum, unit) => sum + (unit.polygons || []).length,
      0,
    );
    const rings = units.reduce(
      (sum, unit) =>
        sum + (unit.polygons || []).reduce((n, poly) => n + poly.length, 0),
      0,
    );
    return {
      count: units.length,
      polygons,
      detail: msg('aires dérivées de Natural Earth admin-1'),
      rings,
      buildAt: pack.meta?.builtAt || null,
      meta: pack.meta || {},
      objects: units,
      // La fiche porte la table demandée : nom, code et superficie de chaque
      // unité, relus dans le paquet.
      units: units.map((unit) => ({
        name: unit.name,
        code: unit.code,
        areaKm2: unit.areaKm2,
      })),
    };
  }
  if (kind === 'cities') {
    const places = pack.places || [];
    return {
      count: places.length,
      detail: msg('points réels, seuil de population écrit dans la fiche'),
      threshold: pack.meta?.filter?.threshold ?? AU_CITY_POPULATION_THRESHOLD,
      buildAt: pack.meta?.builtAt || null,
      meta: pack.meta || {},
      objects: places,
    };
  }
  if (kind === 'mines') {
    const sites = pack.sites || [];
    return {
      count: sites.length,
      detail: msg('points natifs de MRDS'),
      buildAt: pack.meta?.builtAt || null,
      meta: pack.meta || {},
      objects: sites,
      // Ce que la source ne publie pas : dit dans la fiche, pas caché.
      withoutCommodity: sites.filter((site) => !site.commodity).length,
      withoutDepositType: sites.filter((site) => !site.depositType).length,
    };
  }
  throw new Error(`pas de paquet pour ${kind}`);
}

/** Ce que la ligne du panneau montre : licence, source, cadence, rendus, limites. */
export function auGeographyRowInfo(spec, facts = null) {
  const fiche = auGeographyFiche(spec, facts);
  return [
    msg('Licence'),
    fiche.licence,
    msg('Source'),
    fiche.attribution,
    msg('Cadence'),
    fiche.cadence,
    msg('Forme'),
    fiche.shape,
    // Rien n'est dessiné tant que la couche est éteinte : aucun compte n'est
    // annoncé avant la première lecture.
    facts ? msg('Dessiné') : null,
    facts ? `${facts.count} ${spec.unit}` : null,
    facts?.polygons ? `${facts.polygons} ${msg('polygones')}` : null,
    fiche.selectionOf
      ? `${msg('Sélection de la couche')} ${fiche.selectionOf}`
      : null,
    msg('Rendus'),
    spec.renders.map((rendu) => rendu.mode).join(', '),
    msg('Limites'),
    spec.limits.join(' '),
    `${spec.untested.length} ${msg('points non testés')}`,
    spec.untested.join(' '),
    msg('Interdites de citation'),
    AU_FORBIDDEN_SOURCE_IDS.join(', '),
    AU_PERSONAL_DATA_BAN,
  ]
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');
}

/** Les limites que seul le contenu du paquet révèle, écrites dans la fiche. */
function computedLimits(spec, facts) {
  const lines = [];
  if (spec.kind === 'mines' && facts) {
    if (facts.withoutCommodity)
      lines.push(`${facts.withoutCommodity} ${msg('sites sans minerai publié : la source ne donne pas de `commod1`')}`);
    if (facts.withoutDepositType)
      lines.push(`${facts.withoutDepositType} ${msg('sites sans type de gisement publié')}`);
  }
  if (spec.kind === 'cities' && facts)
    lines.push(
      `${facts.threshold ?? AU_CITY_POPULATION_THRESHOLD} ${msg('habitants : seuil de population appliqué')}`,
    );
  return lines;
}

/** La fiche complète d'une couche de géographie. */
export function auGeographyFiche(spec, facts = null) {
  return {
    id: spec.id,
    country: 'AU',
    countryNumber: 6,
    state: 'documented',
    title: spec.name,
    shape: spec.shape,
    unit: spec.unit,
    renders: spec.renders.map((rendu) => ({ ...rendu })),
    licence: spec.licence,
    attribution: spec.attribution,
    cadence: auGeoLayerCadence(spec),
    cadenceKey: spec.cadence,
    source: {
      name: spec.source.name,
      url: spec.source.url,
      licence: spec.licence,
      checkedAt: facts?.buildAt || null,
    },
    selectionOf: spec.selectionOf || null,
    counts: facts
      ? {
          drawn: facts.count,
          detail: facts.detail,
          threshold: facts.threshold ?? null,
          polygons: facts.polygons ?? null,
          units: facts.units ?? null,
          withoutCommodity: facts.withoutCommodity ?? null,
          withoutDepositType: facts.withoutDepositType ?? null,
        }
      : null,
    limits: [...spec.limits, ...computedLimits(spec, facts)],
    untested: spec.untested,
    forbiddenCitations: AU_FORBIDDEN_SOURCE_IDS,
    personalDataBan: AU_PERSONAL_DATA_BAN,
  };
}

/** Résumé vérifiable par les tests. */
export function auGeographySummary() {
  return {
    layers: AU_GEO_SPECS.length,
    polygons: AU_GEO_SPECS.filter((spec) => spec.kind === 'states').length,
    points: AU_GEO_SPECS.filter((spec) => spec.kind !== 'states').length,
    selectionLayers: AU_GEO_SPECS.filter((spec) => spec.selectionOf).length,
    cadences: [...new Set(AU_GEO_SPECS.map(auGeoLayerCadence))],
  };
}


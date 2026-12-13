/**
 * Registre des couches et des flux repris du catalogue worldmonitor.
 *
 * `catalogue.json` ne contient que des faits de catalogue : identifiant de
 * couche, libellé, catégorie, fournisseur, adresse annoncée. Aucun code du
 * dépôt amont n'est repris ; la lecture des flux est écrite ici, avec les
 * lecteurs d'ATLAS.
 *
 * `measurements.json` porte le relevé mesuré, couche par couche : une requête
 * réelle par adresse, son code HTTP, sa taille, son échantillon borné, et le
 * verdict qui en découle. C'est lui qui décide de l'état d'accès, jamais le
 * libellé de la couche.
 *
 * Trois états, dits une seule fois :
 * - `live`        : la source répond sans clé et un lecteur la lit ici.
 * - `key`         : la source refuse la lecture sans clé ; `reason` dit laquelle.
 * - `unavailable` : aucune source publique lisible (jeu embarqué dans la
 *   source, source morte, réponse non bornée) ; `reason` dit pourquoi.
 */
import { msg } from '../i18n/marker.js';
import catalogue from './catalogue.json' with { type: 'json' };
import measurements from './measurements.json' with { type: 'json' };
// Une couche ATLAS par fichier : le registre les range, il ne les définit pas.
import { ACCELERATORS_ENTRY } from './layers/accelerators.mjs';
import { BASES_ENTRY } from './layers/bases.mjs';
import { CENTRAL_BANKS_ENTRY } from './layers/centralBanks.mjs';
import { FINANCIAL_CENTERS_ENTRY } from './layers/financialCenters.mjs';
import { NUCLEAR_PLANTS_ENTRY } from './layers/nuclearPlants.mjs';
import { GPS_JAM_ENTRY } from './layers/gpsJamming.mjs';
import { SPACEPORTS_WIKIDATA_ENTRY } from './layers/spaceportsWikidata.mjs';
import { STARTUP_HUBS_ENTRY } from './layers/startupHubs.mjs';
import { OFAC_SANCTIONS_ENTRY } from './layers/ofacSanctions.mjs';
import { TRADE_ROUTES_ENTRY } from './layers/tradeRoutes.mjs';
import { WATERWAYS_ENTRY } from './layers/waterways.mjs';
import { TECH_HQ_ENTRY } from './layers/techHqs.mjs';
import { WORLD_PORTS_ENTRY } from './layers/worldPorts.mjs';

export const CATALOGUE_ORIGIN = catalogue.origin;
export const MEASURED_AT = measurements.measuredAt;
export const MEASUREMENT_METHOD = measurements.method;

const MEASURED = measurements.layers;
const MEASURED_FEEDS = measurements.feeds || {};

/** A catalogue row with the measured verdict applied, when there is one. */
function mergedLayer(entry) {
  const fact = MEASURED[entry.id];
  if (!fact) return Object.freeze({ ...entry });
  const { reason, sources, access, ...rest } = fact;
  const merged = { ...entry, ...rest, access: access || entry.access };
  // The catalogue's provisional reason describes an unmeasured entry; the
  // measurement replaces it, and a live entry carries none.
  delete merged.reason;
  if (reason) merged.reason = reason;
  if (sources) {
    merged.sources = Object.freeze(
      sources.map((source) => Object.freeze({ ...source })),
    );
    merged.sourceUrl = merged.sourceUrl || sources[0]?.url;
  }
  if (merged.probe) merged.probe = Object.freeze({ ...merged.probe });
  return Object.freeze(merged);
}

/**
 * A feed row with the measured refusal applied, when there is one. A feed that
 * answered on the measurement day carries no probe: its count comes from the
 * read route, never from a stored figure.
 */
function mergedFeed(entry) {
  const fact = MEASURED_FEEDS[entry.id];
  if (!fact) return Object.freeze({ ...entry });
  return Object.freeze({
    ...entry,
    probe: Object.freeze({ http: fact.http, bytes: fact.bytes }),
  });
}

export const WORLD_LAYERS = Object.freeze(catalogue.layers.map(mergedLayer));
export const WORLD_FEEDS = Object.freeze(catalogue.feeds.map(mergedFeed));

/**
 * Familles servies deux fois : le catalogue amont et une couche de
 * l'application lisent le même fournisseur.
 *
 * La ligne amont reste dans `WORLD_LAYERS` — la reproduction du catalogue est
 * fidèle — et `worldEntry` la résout toujours, parce que des couches ATLAS y
 * lisent leurs points. Elle quitte le catalogue servi et le résumé : une seule
 * entrée par famille, dans cette liste et nulle part ailleurs.
 */
const SERVED_BY_APP_LAYER = Object.freeze({
  flights: 'flights',
  military: 'military',
  satellites: 'satellites',
  fires: 'local-firms',
  cables: 'telegeography-submarine-cables',
  datacenters: 'local-datacenters',
});

/** Les couches du catalogue qui ne doublonnent pas une couche branchée. */
export const SERVED_LAYERS = Object.freeze(
  WORLD_LAYERS.filter((entry) => !SERVED_BY_APP_LAYER[entry.id]),
);

/** La couche qui sert déjà cette famille, ou null quand il n'y a pas de doublon. */
export function duplicateOf(id) {
  return SERVED_BY_APP_LAYER[String(id || '')] || null;
}

/** A feed counted as refused: the measurement has a code, and it is not 200. */
export function isRefused(entry) {
  return typeof entry?.probe?.http === 'number' && entry.probe.http !== 200;
}
export const WORLD_ENTRIES = Object.freeze([...WORLD_LAYERS, ...WORLD_FEEDS]);

/**
 * Entries ATLAS owns, beside the reproduced upstream catalogue.
 *
 * They never enter `WORLD_LAYERS` or the catalogue summary: the panel counts
 * the upstream catalogue, and a local source must not change those figures.
 * They do enter `worldEntry`, so `/api/world/read` serves them with the same
 * reader, the same HTTP bounds and the same cache as every other entry.
 */
// The query is the entry's public address: it names the class, the point and
// the two words a row shows. Wikidata answers in JSON and needs no key.
const WIKIDATA_SPACEPORTS = [
  'SELECT ?label ?coord ?note WHERE {',
  '  ?item wdt:P31/wdt:P279* wd:Q194188; wdt:P625 ?coord; rdfs:label ?label.',
  '  FILTER(LANG(?label) = "en")',
  '  OPTIONAL { ?item wdt:P17 ?country. ?country rdfs:label ?note.',
  '    FILTER(LANG(?note) = "en") }',
  '}',
].join('\n');

const WIKIDATA_CENTRAL_BANKS = [
  'SELECT ?label ?coord ?note WHERE {',
  '  ?item wdt:P31/wdt:P279* wd:Q66344; wdt:P625 ?coord; rdfs:label ?label.',
  '  FILTER(LANG(?label) = "en")',
  '  OPTIONAL { ?item wdt:P17 ?country. ?country rdfs:label ?note.',
  '    FILTER(LANG(?note) = "en") }',
  '}',
].join('\n');

const WIKIDATA_STOCK_EXCHANGES = [
  'SELECT ?label ?coord ?note WHERE {',
  '  ?item wdt:P31/wdt:P279* wd:Q11691; wdt:P625 ?coord; rdfs:label ?label.',
  '  FILTER(LANG(?label) = "en")',
  '  OPTIONAL { ?item wdt:P17 ?country. ?country rdfs:label ?note.',
  '    FILTER(LANG(?note) = "en") }',
  '}',
].join('\n');

export const LOCAL_ENTRIES = Object.freeze([
  Object.freeze({
    id: "wind-field",
    kind: "layer",
    label: msg("Wind field"),
    category: "meteo",
    provider: "NOAA NCEP GFS, servi par le proxy de vent du site",
    attribution: msg("Source : NOAA NCEP GFS, domaine public des États-Unis"),
    license: "U.S. Public Domain (NOAA GFS)",
    access: "live",
    unit: "nœuds",
  }),
  Object.freeze({
    id: 'spaceports',
    kind: 'layer',
    label: msg('Spaceports'),
    category: 'infrastructure',
    provider: 'Wikidata',
    attribution: msg('Source : Wikidata, CC0 1.0'),
    license: 'CC0 1.0 (Wikidata)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    access: 'live',
    reader: 'wikidata',
    unit: 'spatioports',
    sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(WIKIDATA_SPACEPORTS)}`,
    // Wikidata answers 403 to an agent that names no contact point.
    userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
    maxBytes: 2_000_000,
    timeoutMs: 60_000,
    cacheMs: 12 * 60 * 60 * 1000,
  }),
  Object.freeze({
    id: 'central-banks',
    kind: 'layer',
    label: msg('Central Banks'),
    category: 'economie',
    provider: 'Wikidata',
    attribution: msg('Source : Wikidata, CC0 1.0'),
    license: 'CC0 1.0 (Wikidata)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    access: 'live',
    reader: 'wikidata',
    unit: 'banques centrales',
    sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(WIKIDATA_CENTRAL_BANKS)}`,
    // Wikidata answers 403 to an agent that names no contact point.
    userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
    maxBytes: 2_000_000,
    timeoutMs: 60_000,
    cacheMs: 12 * 60 * 60 * 1000,
  }),
  Object.freeze({
    id: 'stock-exchanges',
    kind: 'layer',
    label: msg('Stock Exchanges'),
    category: 'economie',
    provider: 'Wikidata',
    attribution: msg('Source : Wikidata, CC0 1.0'),
    license: 'CC0 1.0 (Wikidata)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    access: 'live',
    reader: 'wikidata',
    unit: 'bourses',
    sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(WIKIDATA_STOCK_EXCHANGES)}`,
    // Wikidata answers 403 to an agent that names no contact point.
    userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
    maxBytes: 2_000_000,
    timeoutMs: 60_000,
    cacheMs: 12 * 60 * 60 * 1000,
  }),
  Object.freeze({
    id: 'sanctions-uk',
    kind: 'layer',
    label: msg('UK Sanctions List'),
    category: 'sanctions',
    provider: 'Foreign, Commonwealth & Development Office (UK)',
    // OGL v3 makes the attribution a condition of the licence, so it travels
    // with the entry and the layer shows it verbatim.
    attribution:
      'Source : UK Sanctions List (FCDO), Open Government Licence v3',
    license: 'Open Government Licence v3',
    licenseUrl:
      'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
    access: 'live',
    reader: 'csv',
    unit: 'fiches',
    sourceUrl: 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv',
    // The published CSV is ~50 MB; the default 8 MB bound would refuse it.
    maxBytes: 60_000_000,
    timeoutMs: 90_000,
    cacheMs: 6 * 60 * 60 * 1000,
    uniqueBy: 'id',
    fields: Object.freeze({
      id: 'Unique ID',
      name: 'Name 6',
      givenName: 'Name 1',
      nonLatin: 'Name non-latin script',
      designation: 'Designation Type',
      regime: 'Regime Name',
      designatedAt: 'Date Designated',
      updatedAt: 'Last Updated',
      entityType: 'Type of entity',
      shipType: 'Type of ship',
      imo: 'IMO number',
    }),
  }),
  Object.freeze({
    id: 'nuclear',
    kind: 'layer',
    label: msg('Nuclear'),
    category: 'energie',
    provider: 'World Resources Institute — Global Power Plant Database',
    attribution: msg(
      'Source : Global Power Plant Database, World Resources Institute, CC BY 4.0',
    ),
    license: 'CC BY 4.0 (WRI)',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    access: 'live',
    reader: 'csv',
    unit: 'réacteurs',
    sourceUrl:
      'https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv',
    maxBytes: 20_000_000,
    timeoutMs: 120_000,
    cacheMs: 6 * 60 * 60 * 1000,
    fields: Object.freeze({
      id: 'gppd_idnr',
      name: 'name',
      country: 'country_long',
      fuel: 'primary_fuel',
      capacity: 'capacity_mw',
      lat: 'latitude',
      lon: 'longitude',
    }),
    point: Object.freeze({
      title: 'name',
      meta: Object.freeze(['capacity', 'country']),
      // The table lists every power plant; this layer keeps the reactors.
      keep: Object.freeze({ key: 'fuel', equals: 'Nuclear' }),
    }),
  }),
  Object.freeze({
    id: 'happiness',
    kind: 'layer',
    label: msg('World Happiness'),
    category: 'societe',
    provider:
      'World Happiness Report (via Our World in Data) + World Bank reference',
    attribution: msg(
      'Source : World Happiness Report (Cantril ladder) via Our World in Data, CC BY 4.0 — positions : référentiel Banque mondiale, CC BY 4.0',
    ),
    license: 'CC BY 4.0 (Our World in Data, World Bank)',
    licenseUrl: 'https://datacatalog.worldbank.org/public-licenses',
    access: 'live',
    reader: 'happiness',
    unit: 'pays',
    sourceUrl:
      'https://ourworldindata.org/grapher/happiness-cantril-ladder.csv?v=1&csvType=full&useColumnShortNames=true',
    // The position comes from this reference, and the fiche says so.
    pairUrl:
      'https://api.worldbank.org/v2/country/all?format=json&per_page=400',
    maxBytes: 4_000_000,
    timeoutMs: 90_000,
    cacheMs: 6 * 60 * 60 * 1000,
  }),
  Object.freeze({
    id: 'displacement',
    kind: 'layer',
    label: msg('Displacement Flows'),
    category: 'societe',
    provider: 'UNHCR Refugee Population Statistics Database',
    // CC BY 4.0: attribution is required, in this exact form.
    attribution: msg(
      'Source : UNHCR Refugee Population Statistics Database, CC BY 4.0',
    ),
    license: 'CC BY 4.0 (UNHCR)',
    licenseUrl:
      'https://www.unhcr.org/what-we-do/data-and-publications/data-and-statistics/terms-use-datasets',
    access: 'live',
    reader: 'json-records-by-country',
    unit: 'fiches',
    // One API page, latest complete year, all origins and all asylums.
    sourceUrl:
      'https://api.unhcr.org/population/v1/population/?limit=10000&year=2024&coo_all=true&coa_all=true',
    maxBytes: 6_000_000,
    timeoutMs: 90_000,
    cacheMs: 6 * 60 * 60 * 1000,
    items: 'items',
    fields: Object.freeze({
      year: 'year',
      origin: 'coo_name',
      originIso: 'coo_iso',
      asylum: 'coa_name',
      refugees: 'refugees',
      asylumSeekers: 'asylum_seekers',
      idps: 'idps',
      returnedRefugees: 'returned_refugees',
      stateless: 'stateless',
    }),
    // The source publishes countries, not coordinates. One point per origin
    // country comes from a named reference, and the fiche says whose point it
    // is; a country the reference cannot place stays unplaced, never at 0,0.
    position: Object.freeze({
      iso: 'originIso',
      note: "point dérivé du pays d'origine",
      reference: 'référentiel Natural Earth 1:10m admin-0',
    }),
  }),
  Object.freeze({
    id: 'minerals',
    kind: 'layer',
    label: msg('Critical Minerals'),
    category: 'economie',
    provider: 'USGS Mineral Resources Data System (MRDS)',
    // USGS data is in the U.S. public domain; credit is asked, not required.
    attribution: msg(
      'Source : USGS Mineral Resources Data System (MRDS), domaine public américain',
    ),
    license: 'U.S. Public Domain (USGS)',
    licenseUrl:
      'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits',
    access: 'live',
    reader: 'csv',
    unit: 'gisements',
    sourceUrl: 'https://mrdata.usgs.gov/mrds/mrds.csv',
    // The published CSV is ~137 MB: the default 8 MB bound would refuse it.
    maxBytes: 160_000_000,
    // 304 613 gisements = 69 Mo de points : au-delà de ce qu'une page lit, la
    // coupe est déclarée par `limite` (pointsStockes, publieParSource), jamais
    // silencieuse.
    maxPoints: 2000,
    timeoutMs: 240_000,
    cacheMs: 6 * 60 * 60 * 1000,
    fields: Object.freeze({
      id: 'dep_id',
      name: 'site_name',
      country: 'country',
      state: 'state',
      commodity: 'commod1',
      depositType: 'dep_type',
      url: 'url',
      lat: 'latitude',
      lon: 'longitude',
    }),
    point: Object.freeze({
      title: 'name',
      meta: Object.freeze(['commodity', 'country', 'state']),
      link: 'url',
    }),
  }),
  Object.freeze({
    id: 'sanctions-eu',
    kind: 'layer',
    label: msg('EU consolidated sanctions list'),
    category: 'sanctions',
    provider: 'European Union — Financial Sanctions Database',
    // Decision 2011/833/EU makes the source mention a condition of reuse.
    attribution: msg('Source : liste consolidée UE, décision 2011/833/EU'),
    license: 'Décision 2011/833/EU',
    licenseUrl:
      'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32011D0833',
    access: 'live',
    reader: 'sanctions-xml',
    unit: 'fiches',
    sourceUrl:
      'https://webgate.ec.europa.eu/fsd/fsf/public/files/xmlFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw',
    // The published export is ~27 MB and reads in ~80 s: the CSV bounds refuse it.
    maxBytes: 40_000_000,
    timeoutMs: 200_000,
    cacheMs: 6 * 60 * 60 * 1000,
  }),
  // Entrée du catalogue amont sans flux public, lue chez Wikidata. Les
  // centres de données n'ont pas d'entrée ici : la couche `local-datacenters`
  // (OpenStreetMap, 4 352 points) les sert déjà.
  TECH_HQ_ENTRY,
  // Cellules H3 du fichier du jour de gpsjam.org, posées au centre de leur
  // cellule par h3-js. Point dérivé, annoncé dans la fiche.
  GPS_JAM_ENTRY,
  // Quatre classes Wikidata, point publié par P625 : bases, cosmodromes,
  // banques centrales, centres financiers. CC0, sans clé.
  BASES_ENTRY,
  SPACEPORTS_WIKIDATA_ENTRY,
  CENTRAL_BANKS_ENTRY,
  FINANCIAL_CENTERS_ENTRY,
  NUCLEAR_PLANTS_ENTRY,
  // Deux classes Wikidata de plus, point publié par P625 : incubateurs
  // d'entreprises et hubs d'innovation. CC0, sans clé.
  ACCELERATORS_ENTRY,
  STARTUP_HUBS_ENTRY,
  // Détroits de Wikidata (Q37901) : la couche du catalogue s'appelle « routes
  // commerciales », ce qu'elle dessine est un point par détroit.
  TRADE_ROUTES_ENTRY,
  // Canaux de Wikidata (Q12284) : la couche `waterways` du catalogue s'appelle
  // « Chokepoints » ; elle dessine ici des canaux construits, pas des détroits.
  WATERWAYS_ENTRY,
  // Liste SDN de l'OFAC : l'export XML du Trésor américain, domaine public,
  // lu sans clé par la route du catalogue.
  OFAC_SANCTIONS_ENTRY,
  // Ports mondiaux : World Port Index (NGA), point publié par la source,
  // lu page par page sur le service cartographique officiel.
  WORLD_PORTS_ENTRY,
]);

const BY_ID = new Map(
  [...WORLD_ENTRIES, ...LOCAL_ENTRIES].map((entry) => [entry.id, entry]),
);

/** One catalogue entry, layer or feed, or null. */
export function worldEntry(id) {
  return BY_ID.get(String(id || '')) || null;
}

/** Whether an entry can be read here, without a key. */
export function isReadable(entry) {
  if (entry?.access !== 'live') return false;
  return typeof (entry.sourceUrl || entry.url) === 'string';
}

/** Counts the panel and the report quote; derived, never written by hand. */
export function catalogueSummary() {
  const tally = (rows, access) =>
    rows.filter((entry) => entry.access === access).length;
  return {
    layers: SERVED_LAYERS.length,
    feeds: WORLD_FEEDS.length,
    liveLayers: tally(SERVED_LAYERS, 'live'),
    keyLayers: tally(SERVED_LAYERS, 'key'),
    unavailableLayers: tally(SERVED_LAYERS, 'unavailable'),
    liveFeeds: tally(WORLD_FEEDS, 'live'),
    refusedFeeds: WORLD_FEEDS.filter(isRefused).length,
    measuredAt: MEASURED_AT,
  };
}

/** The catalogue as the API serves it: no reader internals, no source code. */
export function publicEntry(entry, kind) {
  return {
    id: entry.id,
    kind,
    label: entry.label ?? entry.name,
    category: entry.category,
    provider: entry.provider,
    attribution: entry.attribution,
    license: entry.license,
    access: entry.access,
    ...(entry.sourceUrl || entry.url
      ? { sourceUrl: entry.sourceUrl || entry.url }
      : {}),
    ...(entry.sources ? { sources: entry.sources } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...(entry.unit ? { unit: entry.unit } : {}),
    ...(entry.sample ? { sample: entry.sample } : {}),
    ...(entry.probe
      ? { probe: { http: entry.probe.http, bytes: entry.probe.bytes } }
      : {}),
  };
}

export function publicCatalogue() {
  return {
    origin: CATALOGUE_ORIGIN,
    summary: catalogueSummary(),
    layers: SERVED_LAYERS.map((entry) => publicEntry(entry, 'layer')),
    feeds: WORLD_FEEDS.map((entry) => publicEntry(entry, 'feed')),
  };
}

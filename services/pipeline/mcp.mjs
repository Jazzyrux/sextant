/**
 * Le MCP maison du pipeline.
 *
 * CKAN n'est pas un serveur MCP dont le pipeline serait client : c'est une
 * source enregistrée ici, comme les données macro, le carnet d'entreprises et
 * le pipeline lui-même. Les outils sont génériques (`pipeline_catalog`,
 * `pipeline_query`, `pipeline_layers`) pour qu'une nouvelle source s'ajoute au
 * registre sans réécrire le protocole ni les couches de Sextant.
 */

import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { atlasCockpitSnapshot } from '../starnet/core/atlasCockpit.js';
import { bboxOf, insideBbox } from '../shared/bbox.js';
import {
  analyzeCkanPortal,
  ckanSiloStatus,
  datastoreSearch,
  inspectPackage,
  readSiloPoints,
  readSiloRows,
  searchCkanCatalog,
} from './ckan.mjs';
import {
  atlasSqlLayer,
  atlasSqlStatus,
  ingestAtlasToSql,
  queryAtlasSql,
} from './atlasSql.mjs';
import { loadCkanSurvey } from './ckanSurvey.mjs';
import {
  ATLAS_LAYERS,
  atlasBreakdown,
  atlasCatalog,
  atlasSourceLayer,
  atlasStatus,
  countryAnalysis,
  discoverPortalPoints,
  filterAtlasPoints,
  loadAtlasSnapshot,
} from './atlas.mjs';
import {
  filterGdpPoints,
  gdpStatus,
  loadGdpSnapshot,
} from './indicators.mjs';
import {
  defibrillatorStatus,
  filterDefibrillatorPoints,
  loadDefibrillatorSnapshot,
} from './defibrillators.mjs';
import {
  filterPlacePoints,
  loadPlaceSnapshot,
  placeSource,
  placeStatus,
} from './places.mjs';
import {
  PROVIDER_SOURCES,
  providerDescriptors,
  providerPath,
} from './providers.mjs';

const SERVER_NAME = 'sextant-pipeline';
const SERVER_VERSION = '3.0.0';
const PROTOCOL_VERSION = '2024-11-05';

const text = (value) => JSON.stringify(value, null, 2);

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function number(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

const COMPANY_SELECT = `id, source, source_id, name, legal_name, country, city,
  address, sector, industry, website, phone, email, lat, lon, registration,
  siret, siren, confidence, updated_at`;

function isoTime(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return new Date(numeric > 1e12 ? numeric : numeric * 1000).toISOString();
}

function companyCoverage() {
  const file = 'docs/dataset-coverage.json';
  if (!existsSync(file)) return new Map();
  try {
    const payload = JSON.parse(readFileSync(file, 'utf8'));
    return new Map(
      (Array.isArray(payload?.sources) ? payload.sources : []).map((row) => [
        row.source,
        row,
      ]),
    );
  } catch {
    return new Map();
  }
}

function companyView(row, coverage) {
  if (!row) return null;
  const source = coverage.get(row.source) || null;
  return {
    id: row.id,
    name: row.name,
    legalName: row.legal_name || null,
    country: row.country || null,
    city: row.city || null,
    address: row.address || null,
    sector: row.sector || null,
    industry: row.industry || null,
    website: row.website || null,
    phone: row.phone || null,
    email: row.email || null,
    registration: row.registration || null,
    siret: row.siret || null,
    siren: row.siren || null,
    coordinates:
      row.lat !== null && row.lon !== null
        ? { lat: row.lat, lon: row.lon }
        : null,
    provenance: {
      source: row.source,
      sourceId: row.source_id || null,
      licence: source?.licence || null,
      observedAt: isoTime(row.updated_at),
      knownAt: new Date().toISOString(),
      confidence: row.confidence || null,
      rowId: row.id,
    },
  };
}

function companyDatabase() {
  const file = process.env.GEV_BUSINESS_DB || '.gev/business.sqlite';
  if (!existsSync(file))
    throw new Error(`Carnet d’entreprises introuvable : ${file}`);
  return new DatabaseSync(file, { readOnly: true });
}

function companySearch(args = {}) {
  const query = String(args.query || '').trim();
  if (query.length < 2)
    throw new Error('query doit contenir au moins 2 caractères');
  const limit = Math.max(1, Math.min(number(args.limit, 10), 50));
  const variants = [
    ...new Set([
      query,
      query.charAt(0).toUpperCase() + query.slice(1),
      query.toUpperCase(),
    ]),
  ];
  const db = companyDatabase();
  try {
    const statement = db.prepare(
      `SELECT ${COMPANY_SELECT} FROM companies
       WHERE name >= ? AND name < ?
       ORDER BY length(name), name
       LIMIT ?`,
    );
    const rows = [];
    const seen = new Set();
    for (const variant of variants) {
      if (rows.length >= limit) break;
      const end = variant.slice(0, -1) + String.fromCharCode(variant.charCodeAt(variant.length - 1) + 1);
      for (const row of statement.all(variant, end, limit - rows.length)) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(row);
        if (rows.length >= limit) break;
      }
    }
    const coverage = companyCoverage();
    return {
      ok: true,
      schema: 'atlas-company-search/1',
      query,
      total: rows.length,
      truncated: rows.length >= limit,
      companies: rows.map((row) => companyView(row, coverage)),
      note:
        'Recherche par préfixe de raison sociale, variantes de casse comprises ; ' +
        'elle utilise l’index companies_name et ne scanne pas les 59 M de lignes.',
    };
  } finally {
    db.close();
  }
}

function companyGet(args = {}) {
  const id = String(args.id || '').trim();
  if (!id) throw new Error('id requis');
  const db = companyDatabase();
  try {
    const row = db
      .prepare(`SELECT ${COMPANY_SELECT} FROM companies WHERE id = ?`)
      .get(id);
    if (!row) throw new Error(`Entreprise introuvable : ${id}`);
    return {
      ok: true,
      schema: 'atlas-company/1',
      company: companyView(row, companyCoverage()),
    };
  } finally {
    db.close();
  }
}

function atlasCoverage() {
  const cockpit = atlasCockpitSnapshot();
  return {
    ok: true,
    schema: 'atlas-coverage/1',
    coverageAt: cockpit.coverageAt,
    summary: cockpit.summary,
    sources: cockpit.spaces.observations.sources,
    note: cockpit.spaces.observations.note,
    evidence: cockpit.spaces.observations.evidence,
  };
}

function atlasMissions(args = {}) {
  const cockpit = atlasCockpitSnapshot();
  const missions = cockpit.spaces.projects.missions;
  const id = String(args.id || '').trim();
  if (!id)
    return {
      ok: true,
      schema: 'atlas-missions/1',
      missions,
      note: cockpit.spaces.projects.note,
    };
  const mission = missions.find((row) => row.id === id);
  if (!mission) throw new Error(`Mission introuvable : ${id}`);
  return { ok: true, schema: 'atlas-mission/1', mission };
}

function pointResult(points, extra = {}) {
  return {
    ok: true,
    schema: 'layer-point/1',
    total: points.length,
    scanned: points.length,
    georeferenced: points.length,
    matching: points.length,
    withoutCoordinates: 0,
    plotted: points.length,
    truncated: false,
    points,
    ...extra,
  };
}

/** Une erreur d'outil est une réponse MCP, pas une exception du serveur. */
function toolError(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: String(message).slice(0, 2000) }],
  };
}

function toolResult(payload) {
  return {
    isError: false,
    structuredContent: payload,
    content: [{ type: 'text', text: text(payload) }],
  };
}

const TOOLS = [
  {
    name: 'pipeline_status',
    title: 'État du pipeline',
    description:
      'État du service, de StarNet, du silo CKAN et du registre de sources.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_sources',
    title: 'Sources du pipeline',
    description:
      'Liste les sources branchées (CKAN, PIB, défibrillateurs, lieux publics, macro, entreprises, pipeline) avec leurs capacités. À appeler avant de choisir une source.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_source',
    title: 'Décrire une source',
    description:
      'Décrit une source du registre, ses capacités et les opérations génériques disponibles.',
    inputSchema: {
      type: 'object',
      properties: { source: { type: 'string' } },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_catalog',
    title: 'Catalogue d’une source',
    description:
      'Interroge le catalogue d’une source. CKAN pagine package_search ; macro et entreprises lisent leur état StarNet.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', default: 'ckan' },
        portal: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'number' },
        maxPages: { type: 'number' },
        maxPackages: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_inspect',
    title: 'Inspecter un jeu CKAN',
    description:
      'Lit une fiche CKAN et classe chacune de ses ressources (datastore, GeoJSON, WMS, WFS, ArcGIS, raster, tabulaire, document, archive, API).',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        packageId: { type: 'string' },
      },
      required: ['portal', 'packageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_survey',
    title: 'Inventaire des catalogues CKAN',
    description:
      'Visite tous les portails CKAN du registre et des candidats DataPortals : nombre de jeux, formats, organisations et licences, sans télécharger les ressources. Un portail en échec est consigné.',
    inputSchema: {
      type: 'object',
      properties: { force: { type: 'boolean' } },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_analyze',
    title: 'Analyser un portail CKAN',
    description:
      'Parcourt un portail CKAN et compte tous les types de ressources réellement rencontrés, avec les services et GeoJSON qui peuvent devenir des couches. Un plafond explicite rend `truncated: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        query: { type: 'string' },
        maxPages: { type: 'number' },
        maxPackages: { type: 'number' },
        limit: { type: 'number' },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_query',
    title: 'Opération générique',
    description:
      'Point d’extension du MCP : exécute une opération déclarée par une source. `pipeline_source` donne les noms disponibles.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string' },
        operation: { type: 'string' },
        params: { type: 'object', additionalProperties: true },
      },
      required: ['source', 'operation'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_records',
    title: 'Lignes du silo',
    description:
      'Lit les lignes dédoublonnées du silo CKAN, filtrées par portail, jeu ou ressource.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        dataset: { type: 'string' },
        resource: { type: 'string' },
        offset: { type: 'number' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_points',
    title: 'Points cartographiques',
    description:
      'Rend des points `layer-point/1` depuis CKAN, la macro ou le carnet d’entreprises. Une ligne sans coordonnées est comptée, jamais placée à (0, 0). Les défibrillateurs ont leur outil dédié, `pipeline_defibrillators`.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', default: 'ckan' },
        portal: { type: 'string' },
        dataset: { type: 'string' },
        resource: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        scanLimit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_extract',
    title: 'Extraire une source CKAN',
    description:
      'Demande l’extraction CKAN au moteur StarNet, puis le silo est lisible par le pipeline. Le portail est obligatoire ; `all` doit être explicite.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        query: { type: 'string' },
        packageId: { type: 'string' },
        resourceId: { type: 'string' },
        country: { type: 'string' },
        all: { type: 'boolean' },
        maxRecords: { type: 'number' },
        maxPackages: { type: 'number' },
        reconcile: { type: 'boolean' },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_datastore',
    title: 'Datastore CKAN',
    description:
      'Lit une page d’un datastore CKAN directement auprès du portail, sans passer par StarNet.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        resourceId: { type: 'string' },
        limit: { type: 'number' },
        offset: { type: 'number' },
      },
      required: ['portal', 'resourceId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_services',
    title: 'Services géospatiaux CKAN',
    description:
      'Liste les ressources WMS, WFS et ArcGIS découvertes dans un portail CKAN, avec leur fiche et leur URL.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string' },
        query: { type: 'string' },
        maxPages: { type: 'number' },
        maxPackages: { type: 'number' },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_gdp',
    title: 'PIB consolidé',
    description:
      'Points `layer-point/1` du PIB consolidé : pays (Banque mondiale), provinces et villes canadiennes (StatCan), ville de Geelong (data.gov.au). Chaque point porte année, unité, mesure et source ; une absence reste absente.',
    inputSchema: {
      type: 'object',
      properties: {
        level: { type: 'string' },
        country: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        force: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_defibrillators',
    title: 'Défibrillateurs consolidés',
    description:
      'Points `layer-point/1` de la couche Défibrillateurs : Trafford Data Lab, Calderdale Council et Basel-Stadt. Chaque point porte sa source, sa commune, son adresse et son accès publié ; une coordonnée absente reste absente.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string' },
        source: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        force: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_places',
    title: 'Bibliothèques et pharmacies',
    description:
      'Points `layer-point/1` des couches Bibliothèques (13) et Pharmacies (57) publiées par Trafford. Chaque point porte sa source, sa catégorie, sa commune, son adresse et son code postal ; une coordonnée absente reste absente.',
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: ['libraries', 'pharmacies'] },
        category: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        force: { type: 'boolean' },
      },
      required: ['theme'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_atlas',
    title: 'Atlas thématique CKAN',
    description:
      'Atlas des couches thématiques construites depuis des jeux CKAN réels : catalogue, analyse par pays, état et points d’une couche, ou mesure des ressources GeoJSON d’un portail. Chaque couche garde sa source, son pays, sa licence et sa géométrie ; une coordonnée absente reste absente.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['catalog', 'countries', 'status', 'points', 'discover'],
        },
        layer: { type: 'string' },
        portal: { type: 'string' },
        query: { type: 'string' },
        country: { type: 'string' },
        theme: { type: 'string' },
        category: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        maxDatasets: { type: 'number' },
        maxResources: { type: 'number' },
        maxPages: { type: 'number' },
        start: { type: 'number' },
        force: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'atlas_company_search',
    title: 'Rechercher une entreprise',
    description:
      'Recherche en lecture seule dans le carnet consolidé par préfixe de raison sociale. Chaque résultat porte sa source, sa licence, sa date d’observation et son identifiant de ligne. Aucun accès SQLite direct n’est demandé à l’agent.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'atlas_company_get',
    title: 'Lire une entreprise',
    description:
      'Lit une fiche entreprise par son identifiant consolidé, avec la même enveloppe de provenance que la recherche.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'atlas_coverage',
    title: 'Couverture ATLAS',
    description:
      'Retourne le rapport de couverture daté, les totaux du carnet et les sources avec leur licence. La couverture est une mesure, pas une promesse de complétude.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'atlas_missions',
    title: 'Missions ATLAS',
    description:
      'Liste les missions du registre, ou lit une mission par son identifiant avec objectif, périmètre, hypothèses, budget, preuves et conditions d’arrêt.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_sqlite',
    title: 'Intégration atlas CKAN → SQLite',
    description:
      'Outil d’intégration des données non temps réel : matérialise les couches et points de l’atlas CKAN dans une base SQLite locale (`ingest`), en donne l’état (`status`) et interroge les lignes par couche, pays, thème, catégorie ou bbox (`query`). Le tracé lit ensuite la base au lieu de rappeler les portails ou de rejouer des lots MCP. L’ingestion est atomique et l’API ne sert SQLite que si le comptage matérialisé égale le comptage publié.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['ingest', 'status', 'query'],
        },
        layer: { type: 'string' },
        country: { type: 'string' },
        theme: { type: 'string' },
        category: { type: 'string' },
        bbox: { type: 'string' },
        limit: { type: 'number' },
        offset: { type: 'number' },
        force: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_layers',
    title: 'Couches du pipeline',
    description:
      'Catalogue `pipeline-layer-catalog/1` des lectures disponibles : PIB, défibrillateurs, bibliothèques, pharmacies, chaque thème de l’atlas, macro et entreprises. Sextant enregistre les couches thématiques PIB, Défibrillateurs, Bibliothèques et Pharmacies, un indicateur mondial par couche d’atlas (les jeux pays sont ses sources), la macro et les entreprises ; les descripteurs CKAN génériques (`ckan-points`, `ckan-services`, `ckan-geojson`) ont été retirés. Les routes CKAN brutes restent des routes d’analyse, et `analyze` expose les services et GeoJSON d’un portail.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string' },
        portal: { type: 'string' },
        analyze: { type: 'boolean' },
        query: { type: 'string' },
        maxPages: { type: 'number' },
        maxPackages: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_inventory',
    title: 'Inventaire de toutes les sources',
    description:
      'Lit l’inventaire unifié des sources de Sextant : toutes les familles (registres nationaux, sources sans compte, sources à compte, fichiers complets, candidats de recherche, découvertes CKAN, serveurs MCP, extraction visuelle, systèmes d’entreprise, macro, BIM Revit), avec le statut réel de chacune, le fichier qui la possède, son endpoint et la dernière sonde. `family` filtre une famille, `status` une liste de statuts, `limit` borne le nombre d’entrées (0 = tout). Une source `needs-account` ou `needs-config` reste visible telle quelle : elle n’est jamais comptée comme connectée.',
    inputSchema: {
      type: 'object',
      properties: {
        family: { type: 'string' },
        status: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pipeline_reconnect',
    title: 'Reconnecter les sources',
    description:
      'Lance le recensement des sources : chaque endpoint public de l’inventaire est réellement sondé, et les serveurs MCP (dont le pont Revit, quand `GEV_REVIT_MCP_URL` est configuré) sont ouverts et interrogés pour compter les lignes réellement reçues. `all: true` balaie tout l’inventaire au lieu du tournant de six entrées. Une source à compte, sous licence ou bloquée reste au statut qu’elle a : aucune donnée n’est inventée et aucun compte n’est créé.',
    inputSchema: {
      type: 'object',
      properties: {
        all: { type: 'boolean' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
];

const TOOL_NAMES = new Set(TOOLS.map((tool) => tool.name));

/**
 * Construit le serveur MCP. `askStarNet` est injecté pour que le même serveur
 * serve le transport HTTP du pipeline et le transport stdio sans dupliquer les
 * gestes.
 */
export function createPipelineMcp({
  askStarNet,
  askSextant = null,
  ckan = {
    analyzeCkanPortal,
    ckanSiloStatus,
    datastoreSearch,
    inspectPackage,
    readSiloPoints,
    readSiloRows,
    searchCkanCatalog,
  },
  defibrillators = {
    defibrillatorStatus,
    filterDefibrillatorPoints,
    loadDefibrillatorSnapshot,
  },
  places = {
    filterPlacePoints,
    loadPlaceSnapshot,
    placeSource,
    placeStatus,
  },
  name = SERVER_NAME,
  version = SERVER_VERSION,
} = {}) {
  if (typeof askStarNet !== 'function')
    throw new Error('askStarNet est requis pour le MCP du pipeline');

  async function pipelineStatus() {
    let starnet = { reachable: false, error: 'non interrogé' };
    try {
      await askStarNet('/health', { timeoutMs: 5000 });
      starnet = { reachable: true, error: null };
    } catch (error) {
      starnet = {
        reachable: false,
        error: String(error?.message || error).slice(0, 300),
      };
    }
    return {
      ok: true,
      service: 'pipeline',
      generatedAt: new Date().toISOString(),
      starnet,
      ckan: ckan.ckanSiloStatus(),
      atlasSql: atlasSqlStatus(),
      mcp: { name, version, tools: TOOLS.length },
    };
  }

  function sourceDescriptors() {
    return [
      ...providerDescriptors(),
      {
        id: 'ckan',
        label: 'CKAN',
        description:
          'Portails CKAN : catalogue paginé, fiches, datastore, silo dédoublonné, extraction et analyse de tous les types de ressources.',
        capabilities: [
          'catalog',
          'survey',
          'inspect',
          'analyze',
          'datastore',
          'records',
          'points',
          'extract',
          'services',
          'geojson',
        ],
        operations: [
          'catalog',
          'survey',
          'inspect',
          'analyze',
          'datastore',
          'records',
          'points',
          'extract',
          'services',
        ],
        transport: 'http',
      },
      {
        id: 'macro',
        label: 'Macro',
        description:
          'Couche macro lue depuis StarNet : sources publiques, points pays et état du snapshot.',
        capabilities: ['catalog', 'status', 'points'],
        operations: ['catalog', 'status', 'points'],
        transport: 'starnet',
      },
      {
        id: 'gdp',
        label: 'PIB',
        description:
          'PIB consolidé : pays Banque mondiale, provinces et villes canadiennes, GRP de Geelong. Provenance, année et unité conservées.',
        capabilities: ['status', 'points'],
        operations: ['status', 'points'],
        transport: 'local',
      },
      {
        id: 'defibrillators',
        label: 'Défibrillateurs',
        description:
          'Couche thématique consolidée depuis Trafford Data Lab, Calderdale Council et Basel-Stadt. Chaque point garde sa source, sa commune, son adresse et son accès publié.',
        capabilities: ['status', 'points'],
        operations: ['status', 'points'],
        transport: 'local',
      },
      {
        id: 'atlas',
        label: 'Atlas thématique',
        description:
          'Couches thématiques distinctes construites depuis des jeux CKAN publiés : santé, éducation, mobilité, environnement, immobilier public. Une entrée par thème et par zone, jamais une couche « macro » unique.',
        capabilities: ['catalog', 'countries', 'status', 'points', 'discover'],
        operations: ['catalog', 'countries', 'status', 'points', 'discover'],
        transport: 'local',
      },
      {
        id: 'places',
        label: 'Bibliothèques et pharmacies',
        description:
          'Deux couches thématiques publiées par Trafford : bibliothèques (13 points) et pharmacies (57 points), avec catégorie, adresse et code postal.',
        capabilities: ['status', 'points'],
        operations: ['status', 'points'],
        transport: 'local',
      },
      {
        id: 'businesses',
        label: 'Entreprises',
        description:
          'Carnet d’entreprises de StarNet : état du livre, recherche et points cartographiques.',
        capabilities: ['status', 'catalog', 'points'],
        operations: ['status', 'catalog', 'points'],
        transport: 'starnet',
      },
      {
        id: 'pipeline',
        label: 'Pipeline',
        description:
          'Le pipeline lui-même : état, journal et catalogue de couches.',
        capabilities: ['status', 'layers'],
        operations: ['status'],
        transport: 'local',
      },
      {
        id: 'inventory',
        label: 'Inventaire des sources',
        description:
          'Les dix familles de l’inventaire unifié (registres, sans compte, à compte, fichiers complets, recherche, découvertes CKAN, serveurs MCP, extraction visuelle, entreprise, macro, BIM Revit) avec le statut réel de chaque source. Lu par `pipeline_inventory`, relancé par `pipeline_reconnect`.',
        capabilities: ['read', 'reconnect'],
        operations: ['read', 'reconnect'],
        transport: 'starnet',
      },
      {
        id: 'revit',
        label: 'BIM Revit',
        description:
          'Famille `revit` : neuf capacités d’un pont MCP Revit (modèle, éléments, catégories, paramètres, niveaux, pièces, feuilles, nomenclatures, familles). `needs-config` tant que `GEV_REVIT_MCP_URL` n’est pas fourni ; une fois configuré, le recensement ouvre le pont et compte les lignes réellement reçues.',
        capabilities: ['inventory', 'probe'],
        operations: [],
        transport: 'mcp',
      },
    ];
  }

  /**
   * L’inventaire unifié, lu chez StarNet qui possède les catalogues. Chaque
   * entrée garde son fichier propriétaire et son statut : une source
   * `needs-account` reste `needs-account`.
   */
  async function inventoryRead(args = {}) {
    const params = new URLSearchParams();
    if (args.family) params.set('family', String(args.family));
    const suffix = params.toString() ? `?${params}` : '';
    const payload = await askStarNet(
      `/api/businesses/sources/inventory${suffix}`,
      { timeoutMs: 60_000 },
    );
    const statuses = String(args.status || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    let entries = Array.isArray(payload?.entries) ? payload.entries : [];
    // StarNet filters on the query, and so does this layer: a caller that only
    // gets the whole inventory back still receives the family it asked for.
    if (args.family)
      entries = entries.filter((entry) => entry.family === args.family);
    if (statuses.length)
      entries = entries.filter((entry) => statuses.includes(entry.status));
    const total = entries.length;
    const limit = number(args.limit, 0);
    if (limit > 0) entries = entries.slice(0, limit);
    return {
      ok: true,
      schema: 'source-inventory/1',
      generatedAt: payload?.generatedAt || null,
      families: Array.isArray(payload?.families) ? payload.families : [],
      counts: payload?.counts || null,
      census: payload?.census || null,
      total,
      returned: entries.length,
      truncated: entries.length < total,
      entries: entries.map((entry) => ({
        id: entry.id,
        family: entry.family,
        label: entry.label,
        country: entry.country ?? null,
        status: entry.status,
        access: entry.access ?? null,
        licence: entry.licence ?? null,
        endpoint: entry.endpoint ?? null,
        provider: entry.provider ?? null,
        provides: entry.provides || [],
        requires: entry.requires || [],
        sourceFile: entry.sourceFile || null,
        docs: entry.docs || null,
        note: entry.note || null,
        health: entry.health || null,
        lastCheckedAt: entry.lastCheckedAt || null,
      })),
    };
  }

  /**
   * Le recensement : il sonde réellement les endpoints publics et ouvre les
   * serveurs MCP configurés. `all: true` balaie tout l’inventaire.
   */
  async function reconnectSources(args = {}) {
    const all = args.all === true || number(args.limit, -1) === 0;
    const requested = all
      ? { all: true }
      : { limit: Math.max(1, Math.min(number(args.limit, 6), 500)) };
    const payload = await askStarNet('/api/businesses/sources/census/run', {
      method: 'POST',
      body: JSON.stringify(requested),
      timeoutMs: 300_000,
    });
    return {
      ok: payload?.result?.ok !== false,
      schema: 'source-reconnect/1',
      requested,
      result: payload?.result ?? payload ?? null,
      census: payload?.census ?? null,
    };
  }

  async function macroPoints(args) {
    const params = new URLSearchParams({
      limit: String(Math.max(1, Math.min(number(args.limit, 20_000), 60_000))),
    });
    const bbox = bboxOf(args.bbox);
    if (bbox) params.set('bbox', bbox.join(','));
    const payload = await askStarNet(`/api/macro/points?${params}`, {
      timeoutMs: 60_000,
    });
    const points = Array.isArray(payload?.points) ? payload.points : [];
    return {
      ok: true,
      schema: 'layer-point/1',
      total: number(payload?.total, points.length),
      scanned: number(payload?.scanned, points.length),
      georeferenced: number(payload?.georeferenced, points.length),
      matching: number(payload?.matching, points.length),
      withoutCoordinates: number(payload?.withoutCoordinates, 0),
      plotted: points.length,
      truncated: Boolean(payload?.truncated),
      points,
      ...(payload?.generatedAt ? { generatedAt: payload.generatedAt } : {}),
    };
  }

  async function businessPoints(args) {
    const params = new URLSearchParams({
      limit: String(Math.max(1, Math.min(number(args.limit, 5000), 5000))),
    });
    if (args.query) params.set('q', args.query);
    const payload = await askStarNet(`/api/businesses/companies?${params}`, {
      timeoutMs: 30_000,
    });
    const rows = Array.isArray(payload?.companies) ? payload.companies : [];
    const bbox = bboxOf(args.bbox);
    const points = rows
      .filter((row) => row?.lat != null && row?.lon != null)
      .filter((row) => insideBbox(row.lat, row.lon, bbox))
      .map((row) => ({
        id: `business:${row.id}`,
        label: row.name || row.id,
        lat: Number(row.lat),
        lon: Number(row.lon),
        city: row.city || null,
        country: row.country || null,
        sector: row.sector || null,
      }));
    return pointResult(points, {
      withoutCoordinates: rows.length - points.length,
    });
  }

  async function ckanPoints(args) {
    const result = ckan.readSiloPoints({
      portal: args.portal || null,
      dataset: args.dataset || null,
      resource: args.resource || null,
      bbox: bboxOf(args.bbox),
      limit: args.limit,
      scanLimit: args.scanLimit,
    });
    return { ...result, available: result.ok };
  }

  async function layers(args = {}) {
    const out = [];
    out.push({
      id: 'gdp-points',
      source: 'gdp',
      kind: 'points',
      label: 'PIB — pays, provinces et villes',
      endpoint: '/api/pipeline/gdp/points',
      geometry: 'point',
    });
    out.push({
      id: 'defibrillators-points',
      source: 'defibrillators',
      kind: 'points',
      label: 'Défibrillateurs — Trafford, Calderdale, Basel-Stadt',
      endpoint: '/api/pipeline/defibrillators/points',
      geometry: 'point',
    });
    out.push({
      id: 'libraries-points',
      source: 'places',
      kind: 'points',
      label: 'Bibliothèques — Trafford',
      endpoint: '/api/pipeline/libraries/points',
      geometry: 'point',
    });
    out.push({
      id: 'pharmacies-points',
      source: 'places',
      kind: 'points',
      label: 'Pharmacies — Trafford',
      endpoint: '/api/pipeline/pharmacies/points',
      geometry: 'point',
    });
    for (const layer of atlasCatalog()) {
      out.push({
        id: layer.id,
        source: 'atlas',
        kind: 'points',
        label: `${layer.label} — ${layer.area || layer.countryLabel}`,
        endpoint: layer.endpoint,
        theme: layer.theme,
        country: layer.country,
        geometry: 'point',
        licence: layer.licence,
      });
    }
    out.push({
      id: 'macro-points',
      source: 'macro',
      kind: 'points',
      label: 'Macro — points pays',
      endpoint: '/api/pipeline/macro/points',
      geometry: 'point',
    });
    out.push({
      id: 'businesses-points',
      source: 'businesses',
      kind: 'points',
      label: 'Entreprises — carnet géolocalisé',
      endpoint: '/api/pipeline/businesses/points',
      geometry: 'point',
    });
    if (args.portal && args.analyze) {
      const analysis = await ckan.analyzeCkanPortal({
        target: args.portal,
        query: args.query || '',
        maxPages: number(args.maxPages, 3),
        maxPackages: number(args.maxPackages, 300),
      });
      for (const layer of analysis.layers) {
        if (layer.id === 'ckan-points') continue;
        if (args.source && layer.source !== args.source) continue;
        out.push(layer);
      }
      return {
        ok: true,
        schema: 'pipeline-layer-catalog/1',
        generatedAt: new Date().toISOString(),
        layers: out,
        analysis: {
          portal: analysis.portal,
          packages: analysis.packages,
          resources: analysis.resources,
          complete: analysis.complete,
          truncated: analysis.truncated,
          reason: analysis.reason,
        },
      };
    }
    return {
      ok: true,
      schema: 'pipeline-layer-catalog/1',
      generatedAt: new Date().toISOString(),
      layers: out,
    };
  }

  const operations = {
    inventory: {
      read: inventoryRead,
      reconnect: reconnectSources,
    },
    ckan: {
      survey: (args = {}) =>
        loadCkanSurvey({ force: args.force === true }),
      catalog: (args) =>
        ckan.searchCkanCatalog({
          target: args.portal,
          query: args.query || '',
          limit: args.limit,
          maxPages: number(args.maxPages, 3),
          maxPackages: number(args.maxPackages, 500),
        }),
      inspect: (args) =>
        ckan.inspectPackage({
          target: args.portal,
          packageId: args.packageId,
        }),
      analyze: (args) =>
        ckan.analyzeCkanPortal({
          target: args.portal,
          query: args.query || '',
          maxPages: number(args.maxPages, 3),
          maxPackages: number(args.maxPackages, 1000),
          limit: args.limit,
        }),
      datastore: (args) =>
        ckan.datastoreSearch({
          target: args.portal,
          resourceId: args.resourceId,
          limit: args.limit,
          offset: args.offset,
        }),
      records: (args) =>
        ckan.readSiloRows({
          portal: args.portal || null,
          dataset: args.dataset || null,
          resource: args.resource || null,
          offset: args.offset,
          limit: args.limit,
        }),
      points: ckanPoints,
      extract: async (args) => {
        if (!args.portal) throw new Error('portal requis');
        const query = new URLSearchParams({ portal: String(args.portal) });
        for (const key of ['q', 'package', 'resource', 'country']) {
          const value = args[key];
          if (value) query.set(key, String(value));
        }
        if (args.all) query.set('all', '1');
        if (args.reconcile) query.set('reconcile', '1');
        for (const key of ['maxRecords', 'maxPackages']) {
          const value = number(args[key], 0);
          if (value > 0) query.set(key, String(value));
        }
        return askStarNet(`/api/macro/ckan/extract?${query}`, {
          method: 'POST',
          body: '{}',
          timeoutMs: 600_000,
        });
      },
      services: async (args) => {
        const analysis = await ckan.analyzeCkanPortal({
          target: args.portal,
          query: args.query || '',
          maxPages: number(args.maxPages, 3),
          maxPackages: number(args.maxPackages, 500),
        });
        return {
          ok: true,
          portal: analysis.portal,
          packages: analysis.packages,
          complete: analysis.complete,
          truncated: analysis.truncated,
          services: analysis.services,
          geoResources: analysis.geoResources,
          layers: analysis.layers.filter(
            (layer) =>
              layer.service || layer.kind === 'geojson' || layer.kind === 'kml',
          ),
        };
      },
    },
    macro: {
      catalog: () => askStarNet('/api/macro/sources', { timeoutMs: 30_000 }),
      status: () => askStarNet('/api/macro/status', { timeoutMs: 30_000 }),
      points: macroPoints,
    },
    defibrillators: {
      status: async () =>
        defibrillators.defibrillatorStatus(
          await defibrillators.loadDefibrillatorSnapshot(),
        ),
      points: async (args) => {
        const snapshot = await defibrillators.loadDefibrillatorSnapshot({
          force: args.force === true,
        });
        const points = defibrillators.filterDefibrillatorPoints(snapshot, {
          country: args.country || null,
          source: args.source || null,
          bbox: bboxOf(args.bbox),
          limit: args.limit,
        });
        return {
          ok: true,
          schema: 'layer-point/1',
          layerId: 'defibrillators',
          total: points.length,
          scanned: snapshot.count || 0,
          georeferenced: points.length,
          matching: points.length,
          plotted: points.length,
          truncated: false,
          points,
          status: defibrillators.defibrillatorStatus(snapshot),
        };
      },
    },
    places: {
      status: async (args) => {
        const theme = String(args.theme || '');
        if (!places.placeSource(theme)) throw new Error(`Thème inconnu : ${theme}`);
        return places.placeStatus(await places.loadPlaceSnapshot(theme));
      },
      points: async (args) => {
        const theme = String(args.theme || '');
        const source = places.placeSource(theme);
        if (!source) throw new Error(`Thème inconnu : ${theme}`);
        const snapshot = await places.loadPlaceSnapshot(theme, {
          force: args.force === true,
        });
        const points = places.filterPlacePoints(snapshot, {
          category: args.category || null,
          bbox: bboxOf(args.bbox),
          limit: args.limit,
        });
        return {
          ok: true,
          schema: 'layer-point/1',
          layerId: theme,
          label: source.label,
          total: points.length,
          scanned: snapshot.count || 0,
          georeferenced: points.length,
          matching: points.length,
          plotted: points.length,
          truncated: false,
          points,
          status: places.placeStatus(snapshot),
        };
      },
    },
    gdp: {
      status: async () => gdpStatus(await loadGdpSnapshot()),
      points: async (args) => {
        const snapshot = await loadGdpSnapshot({ force: args.force === true });
        const points = filterGdpPoints(snapshot, {
          level: args.level || null,
          country: args.country || null,
          bbox: bboxOf(args.bbox),
          limit: args.limit,
        });
        return {
          ok: true,
          schema: 'layer-point/1',
          layerId: 'gdp',
          total: points.length,
          scanned: snapshot.count || 0,
          georeferenced: points.length,
          matching: points.length,
          plotted: points.length,
          truncated: false,
          points,
          status: gdpStatus(snapshot),
        };
      },
    },
    atlas: {
      catalog: () => ({
        ok: true,
        schema: 'pipeline-atlas/1',
        layers: atlasCatalog(),
        breakdown: atlasBreakdown(),
      }),
      countries: async (args = {}) => {
        let survey = null;
        try {
          survey = await loadCkanSurvey({ force: args.force === true });
        } catch {
          survey = null;
        }
        return {
          ok: true,
          schema: 'pipeline-atlas-countries/1',
          generatedAt: new Date().toISOString(),
          countries: countryAnalysis(survey),
          survey: survey
            ? {
                generatedAt: survey.generatedAt,
                portals: survey.portalCount,
                reachable: survey.reachable,
                failed: survey.failed,
                datasets: survey.datasets,
              }
            : null,
        };
      },
      status: async (args = {}) => {
        if (!args.layer) throw new Error('layer requis');
        const snapshot = await loadAtlasSnapshot(args.layer, {
          force: args.force === true,
        });
        return { ...atlasStatus(snapshot), points: undefined };
      },
      points: async (args = {}) => {
        if (!args.layer) throw new Error('layer requis');
        const snapshot = await loadAtlasSnapshot(args.layer, {
          force: args.force === true,
        });
        const limit = number(args.limit, 5000);
        // Une couche volumineuse (la BAN) vit dans son magasin : on l'interroge
        // par fenêtre, page ou maille, comme l'API HTTP.
        const externalLayer =
          snapshot.external === true
            ? (snapshot.sources || [])
                .map((entry) => atlasSourceLayer(entry.id))
                .find((entry) => typeof entry?.query === 'function') || null
            : null;
        const fromStore = externalLayer
          ? externalLayer.query({
              bbox: bboxOf(args.bbox),
              limit,
              offset: number(args.offset, 0),
              grid: args.grid || null,
              category: args.category || null,
            })
          : null;
        const points = fromStore
          ? fromStore.points
          : filterAtlasPoints(snapshot, {
              country: args.country || null,
              theme: args.theme || null,
              category: args.category || null,
              bbox: bboxOf(args.bbox),
              limit,
            });
        return {
          ok: true,
          schema: 'layer-point/1',
          layerId: args.layer,
          label: snapshot.label,
          theme: snapshot.theme,
          country: snapshot.country,
          total: fromStore ? fromStore.matching : snapshot.count,
          scanned: snapshot.features,
          georeferenced: snapshot.count,
          matching: fromStore ? fromStore.matching : snapshot.count,
          plotted: points.length,
          hasMore: fromStore ? fromStore.hasMore : null,
          grid: fromStore ? fromStore.grid : null,
          truncated: false,
          points,
          status: { ...atlasStatus(snapshot), points: undefined },
        };
      },
      discover: async (args = {}) => {
        if (!args.portal) throw new Error('portal requis');
        return discoverPortalPoints({
          portal: args.portal,
          query: args.query || '',
          maxDatasets: number(args.maxDatasets, 5),
          maxResources: number(args.maxResources, 5),
          maxPages: number(args.maxPages, 1),
          start: number(args.start, 0),
        });
      },
    },
    businesses: {
      status: () => askStarNet('/api/businesses/status', { timeoutMs: 30_000 }),
      catalog: (args) => {
        const params = new URLSearchParams({
          limit: String(Math.max(1, Math.min(number(args.limit, 100), 5000))),
        });
        if (args.query) params.set('q', args.query);
        return askStarNet(`/api/businesses/companies?${params}`, {
          timeoutMs: 30_000,
        });
      },
      points: businessPoints,
    },
    pipeline: {
      status: pipelineStatus,
    },
  };

  // Every provider in the registry gets the same bounded read operation. The
  // operation never builds an arbitrary URL: `providerPath` keeps the request
  // under the provider's declared root.
  for (const source of PROVIDER_SOURCES) {
    operations[source.id] = {
      read: (args = {}) => {
        const ask = source.transport === 'starnet' ? askStarNet : askSextant;
        if (typeof ask !== 'function')
          throw new Error(
            `Transport indisponible pour ${source.id} (${source.transport})`,
          );
        let path;
        try {
          path = providerPath(source, args.path || '');
        } catch (error) {
          throw new Error(`${source.id}: ${error.message}`);
        }
        const rawQuery = String(args.query || '');
        const query = rawQuery
          ? rawQuery.startsWith('?')
            ? rawQuery
            : `?${rawQuery}`
          : '';
        return ask(`${path}${query}`, { timeoutMs: 90_000 });
      },
    };
  }

  function requirePortal(args) {
    if (!args.portal) throw new Error('portal requis');
    return args.portal;
  }

  async function callTool(toolName, args = {}) {
    if (!TOOL_NAMES.has(toolName))
      return toolError(`Outil inconnu : ${toolName}`);
    try {
      switch (toolName) {
        case 'pipeline_status':
          return toolResult(await pipelineStatus());
        case 'pipeline_sources':
          return toolResult({ ok: true, sources: sourceDescriptors() });
        case 'pipeline_source': {
          const source = sourceDescriptors().find(
            (row) => row.id === args.source,
          );
          if (!source) return toolError(`Source inconnue : ${args.source}`);
          return toolResult({ ok: true, source });
        }
        case 'pipeline_inventory':
          return toolResult(await inventoryRead(args));
        case 'pipeline_reconnect':
          return toolResult(await reconnectSources(args));
        case 'pipeline_catalog': {
          const source = String(args.source || 'ckan');
          const handler = operations[source]?.catalog;
          if (!handler) return toolError(`Catalogue indisponible : ${source}`);
          return toolResult(await handler(args));
        }
        case 'pipeline_inspect': {
          requirePortal(args);
          if (!args.packageId) throw new Error('packageId requis');
          return toolResult(await operations.ckan.inspect(args));
        }
        case 'pipeline_survey':
          return toolResult(await operations.ckan.survey(args));
        case 'pipeline_analyze':
          requirePortal(args);
          return toolResult(await operations.ckan.analyze(args));
        case 'pipeline_query': {
          const source = String(args.source || '');
          const operation = String(args.operation || '');
          const handler = operations[source]?.[operation];
          if (!handler)
            return toolError(`Opération inconnue : ${source}.${operation}`);
          return toolResult(await handler(args.params || {}));
        }
        case 'pipeline_records':
          return toolResult(await operations.ckan.records(args));
        case 'pipeline_points': {
          const source = String(args.source || 'ckan');
          const handler = operations[source]?.points;
          if (!handler) return toolError(`Points indisponibles : ${source}`);
          return toolResult(await handler(args));
        }
        case 'pipeline_extract':
          requirePortal(args);
          return toolResult(await operations.ckan.extract(args));
        case 'pipeline_datastore':
          requirePortal(args);
          return toolResult(await operations.ckan.datastore(args));
        case 'pipeline_services':
          requirePortal(args);
          return toolResult(await operations.ckan.services(args));
        case 'pipeline_gdp':
          return toolResult(await operations.gdp.points(args));
        case 'pipeline_defibrillators':
          return toolResult(await operations.defibrillators.points(args));
        case 'pipeline_places':
          return toolResult(await operations.places.points(args));
        case 'pipeline_atlas': {
          const action = String(args.action || 'catalog');
          const handler = operations.atlas[action];
          if (!handler) return toolError(`Action d’atlas inconnue : ${action}`);
          return toolResult(await handler(args));
        }
        case 'atlas_company_search':
          return toolResult(companySearch(args));
        case 'atlas_company_get':
          return toolResult(companyGet(args));
        case 'atlas_coverage':
          return toolResult(atlasCoverage());
        case 'atlas_missions':
          return toolResult(atlasMissions(args));
        case 'pipeline_sqlite': {
          const action = String(args.action || 'status');
          if (action === 'ingest') {
            const load = args.force
              ? (id) => loadAtlasSnapshot(id, { force: true })
              : loadAtlasSnapshot;
            return toolResult(
              await ingestAtlasToSql({
                loadSnapshot: load,
                onProgress: null,
              }),
            );
          }
          if (action === 'status') return toolResult(atlasSqlStatus());
          if (action === 'query') {
            if (!args.layer) throw new Error('layer requis');
            const limit = number(args.limit, 5000);
            const result = queryAtlasSql({
              layerId: args.layer,
              country: args.country || null,
              theme: args.theme || null,
              category: args.category || null,
              bbox: bboxOf(args.bbox),
              limit,
              offset: number(args.offset, 0),
            });
            if (!result)
              throw new Error(
                'atlas absent de SQLite : exécutez pipeline_sqlite {action:"ingest"}',
              );
            const layer = atlasSqlLayer(args.layer);
            return toolResult({
              ok: true,
              schema: 'layer-point/1',
              layerId: args.layer,
              label: layer?.label || null,
              theme: layer?.theme || null,
              country: layer?.country || null,
              total: result.total,
              matching: result.total,
              plotted: result.plotted,
              offset: result.offset,
              truncated: result.plotted >= limit,
              storage: 'sqlite',
              points: result.points,
            });
          }
          return toolError(`Action SQLite inconnue : ${action}`);
        }
        case 'pipeline_layers':
          return toolResult(await layers(args));
        default:
          return toolError(`Outil inconnu : ${toolName}`);
      }
    } catch (error) {
      return toolError(error?.message || error);
    }
  }

  const resources = [
    {
      uri: 'pipeline://sources',
      name: 'Sources du pipeline',
      description: 'Le registre des sources branchées et leurs capacités.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://layers',
      name: 'Couches du pipeline',
      description: 'Le catalogue de couches que Sextant peut dessiner.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://ckan/status',
      name: 'État du silo CKAN',
      description: 'Le silo lu par le pipeline, sans le modifier.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://ckan/survey',
      name: 'Inventaire des catalogues CKAN',
      description:
        'Nombre de jeux, formats, organisations et licences annoncés par chaque portail.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://gdp',
      name: 'PIB consolidé',
      description:
        'Observations de PIB avec niveau, année, unité et provenance.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://defibrillators',
      name: 'Défibrillateurs',
      description:
        'Points de défibrillateurs avec source, commune, adresse et accès publié.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://atlas',
      name: 'Atlas thématique',
      description:
        'Le registre des couches thématiques et l’analyse par pays.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://places',
      name: 'Bibliothèques et pharmacies',
      description:
        'État des deux couches de lieux publics publiées par Trafford.',
      mimeType: 'application/json',
    },
    {
      uri: 'pipeline://mcp',
      name: 'Serveur MCP du pipeline',
      description: 'Nom, version et outils exposés.',
      mimeType: 'application/json',
    },
  ];

  async function readResource(uri) {
    switch (uri) {
      case 'pipeline://sources':
        return { ok: true, sources: sourceDescriptors() };
      case 'pipeline://layers':
        return layers();
      case 'pipeline://ckan/status':
        return ckan.ckanSiloStatus();
      case 'pipeline://ckan/survey':
        return loadCkanSurvey();
      case 'pipeline://gdp':
        return operations.gdp.points({ limit: 5000 });
      case 'pipeline://defibrillators':
        return operations.defibrillators.points({ limit: 5000 });
      case 'pipeline://atlas':
        return {
          ok: true,
          schema: 'pipeline-atlas/1',
          layers: atlasCatalog(),
          breakdown: atlasBreakdown(),
          countries: countryAnalysis(
            await loadCkanSurvey().catch(() => null),
          ),
        };
      case 'pipeline://places':
        return {
          libraries: places.placeStatus(
            await places.loadPlaceSnapshot('libraries'),
          ),
          pharmacies: places.placeStatus(
            await places.loadPlaceSnapshot('pharmacies'),
          ),
        };
      case 'pipeline://mcp':
        return { name, version, tools: TOOLS };
      default:
        throw new Error(`Ressource inconnue : ${uri}`);
    }
  }

  async function dispatch(message) {
    const method = String(message?.method || '');
    const params = message?.params || {};
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: String(params.protocolVersion || PROTOCOL_VERSION),
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: { name, version },
          instructions:
            'Pipeline MCP de Sextant. Appelez pipeline_sources, puis pipeline_catalog ou pipeline_analyze. CKAN est une source du registre, pas un serveur séparé.',
        };
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS };
      case 'tools/call':
        return callTool(String(params.name || ''), params.arguments || {});
      case 'resources/list':
        return { resources };
      case 'resources/read':
        return {
          contents: [
            {
              uri: String(params.uri || ''),
              mimeType: 'application/json',
              text: text(await readResource(String(params.uri || ''))),
            },
          ],
        };
      case 'prompts/list':
        return { prompts: [] };
      case 'logging/setLevel':
        return {};
      default:
        if (method.startsWith('notifications/')) return null;
        throw Object.assign(new Error(`Méthode inconnue : ${method}`), {
          code: -32601,
        });
    }
  }

  async function handle(message) {
    if (!message || typeof message !== 'object')
      return rpcError(null, -32600, 'Requête JSON-RPC invalide');
    const id = message.id;
    try {
      const result = await dispatch(message);
      if (result === null || id === undefined || id === null) return null;
      return { jsonrpc: '2.0', id, result };
    } catch (error) {
      return rpcError(
        id,
        error?.code || -32603,
        String(error?.message || error).slice(0, 500),
      );
    }
  }

  return {
    handle,
    callTool,
    listTools: () => TOOLS,
    listResources: () => resources,
    readResource,
    serverInfo: { name, version },
    sources: sourceDescriptors,
    layers,
  };
}

export { PROTOCOL_VERSION, SERVER_NAME, SERVER_VERSION, TOOLS };

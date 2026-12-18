/**
 * ATLAS — lecture du catalogue de 10 000 cas d'usage B2B (pièce 1).
 *
 * Route Worker : GET|HEAD /api/atlas/catalogue-cas
 *   ?q=&famille=&secteur=&type=&source=&page=&limit=&format=json|csv
 *
 * Lit les assets statiques `/atlas/catalogue-cas/index.json` et ses shards via
 * `env.ASSETS.fetch` (même convention que `/api/atlas/zones`). La logique de
 * filtre, pagination et CSV vient de `src/layers/atlas/caseCatalogue.js` :
 * aucune règle dupliquée côté Worker.
 */
import {
  CASE_CATALOGUE_LIMIT,
  CASE_CATALOGUE_PAGE_SIZE,
  caseCsvFilename,
  catalogueFacets,
  filterCases,
  normalizeCatalogueFilters,
  paginateCases,
  toCatalogueCsv,
} from '../src/layers/atlas/caseCatalogue.js';

export const CASE_CATALOGUE_ROUTE = '/api/atlas/catalogue-cas';

const ASSET_ORIGIN = 'https://atlas.local';
const INDEX_PATH = '/atlas/catalogue-cas/index.json';
const SHARD_PATH = '/atlas/catalogue-cas/';

let cache = new WeakMap();

/** Vide le cache de lecture (tests ou changement de déploiement). */
export function resetCaseCatalogueCache() {
  cache = new WeakMap();
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

function blockedError(reason, details = {}) {
  const error = new Error(details.erreur || 'Catalogue des cas indisponible');
  error.status = 503;
  error.blocked = {
    reason,
    index: INDEX_PATH,
    shardsRead: 0,
    shardsTotal: 0,
    bytes: 0,
    ...details,
  };
  return error;
}

async function readJsonAsset(assets, path, state) {
  let response;
  try {
    response = await assets.fetch(new Request(ASSET_ORIGIN + path));
  } catch (error) {
    throw blockedError('asset_injoignable', {
      ...state,
      chemin: path,
      erreur: `Lecture ${path} impossible : ${String(error?.message || error).slice(0, 180)}`,
    });
  }
  if (!response || !response.ok) {
    throw blockedError('asset_introuvable', {
      ...state,
      chemin: path,
      erreur: `Asset ${path} introuvable (HTTP ${response?.status ?? 'inconnu'})`,
    });
  }
  const text = await response.text();
  state.bytes += text.length;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw blockedError('asset_invalide', {
      ...state,
      chemin: path,
      erreur: `JSON invalide dans ${path} : ${String(error?.message || error).slice(0, 180)}`,
    });
  }
}

/**
 * Charge index + shards une seule fois par objet `env.ASSETS` résolu.
 *
 * Seules les données résolues sont mémorisées : jamais une promesse créée
 * par une requête, car le runtime Workers refuse qu'une requête suivante du
 * même isolate attende une promesse née dans une requête terminée.
 */
export async function loadCaseCatalogue(env) {
  const assets = env?.ASSETS;
  if (!assets || typeof assets.fetch !== 'function') {
    throw blockedError('assets_non_relies', {
      erreur: 'env.ASSETS.fetch absent : le catalogue ne peut pas être lu',
    });
  }
  const cached = cache.get(assets);
  if (cached) return cached;
  const state = { shardsRead: 0, shardsTotal: 0, bytes: 0 };
  const index = await readJsonAsset(assets, INDEX_PATH, state);
  if (!index || typeof index !== 'object' || !Array.isArray(index.shards) || !index.shards.length) {
    throw blockedError('index_incomplet', { ...state, erreur: 'index.json sans liste de shards' });
  }
  state.shardsTotal = index.shards.length;
  const cases = [];
  for (const shard of index.shards) {
    const file = String(shard?.file || '');
    if (!/^[a-zA-Z0-9_.-]+\.json$/.test(file)) {
      throw blockedError('shard_invalide', {
        ...state,
        chemin: SHARD_PATH + file,
        erreur: `Nom de shard refusé : ${file || '(vide)'}`,
      });
    }
    const rows = await readJsonAsset(assets, SHARD_PATH + file, state);
    if (!Array.isArray(rows)) {
      throw blockedError('shard_invalide', {
        ...state,
        chemin: SHARD_PATH + file,
        erreur: `Le shard ${file} n'est pas une liste de cas`,
      });
    }
    for (const row of rows) cases.push(row);
    state.shardsRead += 1;
  }
  if (cases.length !== Number(index.total) || cases.length !== CASE_CATALOGUE_LIMIT) {
    throw blockedError('catalogue_incomplet', {
      ...state,
      casLus: cases.length,
      totalAnnonce: Number(index.total) || 0,
      attendu: CASE_CATALOGUE_LIMIT,
      erreur: `Catalogue incomplet : ${cases.length} cas lus, ${Number(index.total) || 0} annoncés, ${CASE_CATALOGUE_LIMIT} attendus`,
    });
  }
  const catalogue = { index, cases, bytes: state.bytes, shardsRead: state.shardsRead };
  cache.set(assets, catalogue);
  return catalogue;
}

export async function caseCatalogueRoute(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== CASE_CATALOGUE_ROUTE) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'Méthode non autorisée', allow: ['GET', 'HEAD'] });
  }
  const format = String(url.searchParams.get('format') || 'json').toLowerCase();
  if (format !== 'json' && format !== 'csv') {
    return json(400, { ok: false, error: 'format attendu : json ou csv' });
  }

  let catalogue;
  try {
    catalogue = await loadCaseCatalogue(env);
  } catch (error) {
    return json(503, {
      ok: false,
      error: error?.message || 'Catalogue des cas indisponible',
      blocked: error?.blocked || {
        reason: 'catalogue_indisponible',
        index: INDEX_PATH,
        shardsRead: 0,
        shardsTotal: 0,
        bytes: 0,
        erreur: String(error?.message || error).slice(0, 180),
      },
    });
  }

  const filters = normalizeCatalogueFilters(url.searchParams);
  const filtered = filterCases(catalogue.cases, filters, catalogue.index);
  const facets = catalogueFacets(catalogue.index);

  if (format === 'csv') {
    const csv = toCatalogueCsv(filtered, catalogue.index);
    return new Response(request.method === 'HEAD' ? null : csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${caseCsvFilename()}"`,
        'Cache-Control': 'no-store',
        'X-Atlas-Total': String(catalogue.cases.length),
        'X-Atlas-Filtered': String(filtered.length),
      },
    });
  }

  const paginated = paginateCases(filtered, {
    page: url.searchParams.get('page') ?? 1,
    limit: url.searchParams.get('limit') ?? CASE_CATALOGUE_PAGE_SIZE,
  });
  const body = {
    ok: true,
    total: catalogue.cases.length,
    filtered: paginated.total,
    page: paginated.page,
    limit: paginated.limit,
    pages: paginated.pages,
    cases: paginated.cases,
    filters,
    facets,
    meta: {
      version: catalogue.index.version ?? 1,
      generatedAt: catalogue.index.generatedAt ?? null,
      shards: catalogue.index.shards.length,
      shardsRead: catalogue.shardsRead,
      bytesLus: catalogue.bytes,
    },
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

import fs from 'node:fs';
import path from 'node:path';

/**
 * Country portal search — the discovery half of a country integration team.
 *
 * The macro-world agent keeps an index of the open-data portals it matched to a
 * country (`.gev/macro/world-portals.json`). When a team has nothing left in its
 * queue, it searches its own portal's CKAN API for a rotated term and enqueues
 * the readable resources as candidates. Nothing is hard-coded per country: the
 * portal list and the terms are generic, and a portal that does not answer is
 * recorded as an error rather than replaced by an invented dataset.
 */

const TERMS = [
  'population',
  'coordinates',
  'municipalities',
  'districts',
  'census',
  'communes',
  'geo',
  'population municipale',
];

const USER_AGENT = 'Sextant country integration army';
const READABLE_FORMATS = new Set(['CSV', 'TSV', 'JSON', 'GEOJSON', 'JSON-STAT']);
const FETCH_TIMEOUT_MS = 25_000;

function portalsFile() {
  return (
    process.env.GEV_WORLD_PORTALS ||
    path.join('.gev', 'macro', 'world-portals.json')
  );
}

let cache = { at: 0, size: 0, portals: [] };

function loadPortals() {
  const file = portalsFile();
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    return [];
  }
  if (cache.at === stat.mtimeMs && cache.size === stat.size) return cache.portals;
  try {
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    const portals = Array.isArray(payload?.portals) ? payload.portals : [];
    cache = { at: stat.mtimeMs, size: stat.size, portals };
    return portals;
  } catch {
    return [];
  }
}

/** CKAN portals the index matched to this country, with a search endpoint. */
export function portalsForCountry(country) {
  const code = String(country || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return [];
  return loadPortals().filter((portal) => {
    const portalCode = String(portal.countryCode || portal.countryName || '')
      .toUpperCase()
      .slice(0, 2);
    // Any portal can be probed: most of the index does not declare its API.
    return portalCode === code && /^https?:\/\//.test(String(portal.url || ''));
  });
}

const API_CACHE = new Map();

async function probe(url, fetchImpl, timeout = 9000) {
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Which API does this portal speak? CKAN advertises itself; data.gouv.fr and
 * Socrata expose different catalogues, and a bare portal is probed once.
 */
async function resolveApi(portal, fetchImpl) {
  if (API_CACHE.has(portal.id)) return API_CACHE.get(portal.id);
  const declared = (portal.apiCandidates || [])[0];
  let resolved = null;
  if (/ckan/i.test(String(portal.apiType || '')) && declared)
    resolved = { kind: 'ckan', url: declared };
  else if (/data\.gouv\.fr/i.test(String(portal.url || '')))
    resolved = {
      kind: 'data.gouv',
      url: 'https://www.data.gouv.fr/api/1/datasets/',
    };
  else {
    if (declared) resolved = { kind: 'ckan', url: declared };
    if (!resolved && portal.url) {
      let origin = null;
      try {
        origin = new URL(portal.url).origin;
      } catch {
        origin = null;
      }
      if (origin) {
        const ckanProbe = await probe(
          `${origin}/api/3/action/package_search?q=population&rows=1`,
          fetchImpl,
        );
        if (Array.isArray(ckanProbe?.result?.results))
          resolved = {
            kind: 'ckan',
            url: `${origin}/api/3/action/package_search`,
          };
        else {
          const odsProbe = await probe(
            `${origin}/api/explore/v2.1/catalog/datasets?limit=1`,
            fetchImpl,
          );
          if (Array.isArray(odsProbe?.results))
            resolved = { kind: 'ods', url: origin };
          else {
            const socrataProbe = await probe(
              `${origin}/api/catalog/v1?q=population&limit=1`,
              fetchImpl,
            );
            if (Array.isArray(socrataProbe?.results))
              resolved = { kind: 'socrata', url: `${origin}/api/catalog/v1` };
          }
        }
      }
    }
  }
  API_CACHE.set(portal.id, resolved);
  return resolved;
}

function guessGranularity(title) {
  const text = String(title || '').toLowerCase();
  if (/neighbo|quartier|iris|ward|sector/.test(text)) return 'subnational';
  if (/commune|municipal|municipio|gemeinde|comune/.test(text))
    return 'municipality';
  if (/county|district|province|prefecture|departement|department/.test(text))
    return 'county';
  return 'subnational';
}

function scoreDataset(dataset) {
  const text = `${dataset.title || ''} ${dataset.name || ''}`.toLowerCase();
  let score = 0;
  if (/popul|habit|bevölk|poblac/.test(text)) score += 4;
  if (/commune|municip|municipio|gemeinde/.test(text)) score += 3;
  if (/coord|geo|lat|lon|gis|shape|boundary/.test(text)) score += 3;
  if (/census|recens/.test(text)) score += 2;
  if (/district|county|province/.test(text)) score += 1;
  return score;
}

/**
 * Search one country's portals for resources a team can actually read.
 * @returns {Promise<{candidates: object[], portals: number, term: string, errors: string[]}>}
 */
export async function discoverCountryDatasets({
  country,
  termIndex = 0,
  fetchImpl = globalThis.fetch,
  limit = 3,
  now = Date.now(),
} = {}) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  const portals = portalsForCountry(country).slice(0, 6);
  if (!portals.length) return { candidates: [], portals: 0, term: null, errors: [] };
  const term = TERMS[Math.abs(Number(termIndex) || 0) % TERMS.length];
  const candidates = [];
  const errors = [];
  for (const portal of portals) {
    if (candidates.length >= limit) break;
    const api = await resolveApi(portal, fetchImpl);
    if (!api) {
      errors.push(`${portal.id}: aucune API de catalogue`);
      continue;
    }
    const url =
      api.kind === 'ckan'
        ? `${api.url}?q=${encodeURIComponent(term)}&rows=8`
        : api.kind === 'data.gouv'
          ? `${api.url}?q=${encodeURIComponent(term)}&page_size=8`
          : api.kind === 'ods'
            ? `${api.url}/api/explore/v2.1/catalog/datasets?limit=8`
            : `${api.url}?q=${encodeURIComponent(term)}&limit=8`;
    const payload = await probe(url, fetchImpl, FETCH_TIMEOUT_MS);
    if (!payload) {
      errors.push(`${portal.id}: catalogue illisible`);
      continue;
    }
    const datasets =
      api.kind === 'ckan'
        ? payload?.result?.results || []
        : api.kind === 'data.gouv'
          ? payload?.data || []
          : api.kind === 'ods'
            ? (payload?.results || [])
                .sort(
                  (left, right) =>
                    Number(
                      (right.fields || []).some((field) =>
                        /geo_?point|geo_?shape|geom/i.test(String(field.name)),
                      ),
                    ) -
                    Number(
                      (left.fields || []).some((field) =>
                        /geo_?point|geo_?shape|geom/i.test(String(field.name)),
                      ),
                    ),
                )
                .map((entry) => ({
                  name: entry.dataset_id,
                  title: entry.metas?.default?.title || entry.dataset_id,
                  notes: entry.metas?.default?.description,
                  organization: { title: entry.metas?.default?.publisher },
                  license_title: entry.metas?.default?.license,
                  resources: [
                    {
                      id: entry.dataset_id,
                      name: entry.dataset_id,
                      format: 'JSON',
                      url: `${api.url}/api/explore/v2.1/catalog/datasets/${entry.dataset_id}/exports/json?limit=1000`,
                    },
                  ],
                }))
            : (payload?.results || []).map((entry) => ({
              name: entry.resource?.id,
              title: entry.resource?.name,
              notes: entry.resource?.description,
              organization: { title: entry.metadata?.domain },
              license_title: entry.metadata?.license,
              resources: [
                {
                  id: entry.resource?.id,
                  name: entry.resource?.name,
                  format: entry.resource?.type || 'JSON',
                  url: entry.permalink || entry.link,
                },
              ],
            }));
    datasets.sort((left, right) => scoreDataset(right) - scoreDataset(left));
    for (const dataset of datasets) {
      if (candidates.length >= limit) break;
      for (const [index, resource] of (dataset.resources || []).entries()) {
        if (candidates.length >= limit) break;
        const format = String(resource.format || '').toUpperCase();
        const isSocrata = api.kind === 'socrata';
        if (!READABLE_FORMATS.has(format) && !isSocrata) continue;
        const resourceUrl = isSocrata
          ? `https://${new URL(portal.url).hostname}/resource/${
              dataset.name
            }.json`
          : String(resource.url || '');
        if (!/^https?:\/\//.test(resourceUrl)) continue;
        candidates.push({
          id: `portal:${portal.id}:${dataset.name || dataset.id}:${
            resource.id || index
          }`,
          kind: 'dataset',
          source: `${api.kind}:${portal.id}`,
          sourceId: dataset.name || dataset.id || null,
          title: `${dataset.title || dataset.name || portal.title} — ${
            resource.name || format
          }`,
          description: dataset.notes ? String(dataset.notes).slice(0, 240) : null,
          endpoint: resourceUrl,
          provider: dataset.organization?.title || portal.title || null,
          country,
          granularity: guessGranularity(`${dataset.title} ${resource.name}`),
          licence: dataset.license_title || null,
          status: 'queued',
          addedAt: new Date(now).toISOString(),
          addedBy: 'country-portal-search',
          lastActionAt: null,
          reason: null,
        });
      }
    }
  }
  return { candidates, portals: portals.length, term, errors };
}

export const PORTAL_SEARCH_TERMS = TERMS;

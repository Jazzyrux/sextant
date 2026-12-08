// The world company book, as the published Worker can state it.
//
// The unified book itself (59 454 896 rows at the last measured census) lives in
// the agents' SQLite on the operator's machine, and a static edition cannot ship
// it. What it can ship — and what the "World Registers" and "Business
// Intelligence" layers read — is the book's measured shape:
//
//  - `/api/businesses/registers`  the world directory of company registers, one
//    entry per jurisdiction, each carrying how many rows of the book it holds
//    and whether a collector can actually read it;
//  - `/api/businesses/book`       totals, per-country rows and the per-source
//    census they come from;
//  - `/api/pipeline/businesses/clusters`  the same book as map cells, so the
//    globe draws real counts per country instead of one arbitrary page of rows;
//  - `/api/pipeline/businesses/completeness`  the completeness of every source,
//    so a truncated register is flagged rather than shown as complete.
//
// Every number here comes from `docs/dataset-coverage.json`, written by
// `scripts/census-watch.mjs` on 2026-11-29, or from the register directory in
// `services/starnet/agents/worldRegisters.js`. Nothing is estimated.
import coverage from '../../../docs/dataset-coverage.json' with { type: 'json' };
import {
  GLOBAL_REGISTERS,
  REGISTER_ACCESS_TOTALS,
  collectionPlan,
  registerCoverage,
  registerFor,
} from '../../../services/starnet/agents/worldRegisters.js';

const PREFIX = '/api/businesses';
const PIPELINE_PREFIX = '/api/pipeline/businesses';

export const routes = Object.freeze([
  { path: `${PREFIX}/registers`, methods: ['GET'] },
  { path: `${PREFIX}/book`, methods: ['GET'] },
  { path: `${PIPELINE_PREFIX}/clusters`, methods: ['GET'] },
  { path: `${PIPELINE_PREFIX}/completeness`, methods: ['GET'] },
]);

/** Rows of the book per country, summed from the measured census. */
export const BOOK_BY_COUNTRY = Object.freeze(
  coverage.sources.reduce((totals, source) => {
    const country = String(source.country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) return totals;
    totals[country] = (totals[country] || 0) + (Number(source.promoted) || 0);
    return totals;
  }, {}),
);

export const BOOK_TOTALS = Object.freeze({
  ...coverage.totals,
  countriesWithRows: Object.values(BOOK_BY_COUNTRY).filter((rows) => rows > 0)
    .length,
});

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

/** The last measured census rows, trimmed to what a reader needs. */
function censusSources() {
  return coverage.sources.map((source) => ({
    source: source.source,
    label: source.label,
    country: source.country || null,
    licence: source.licence || null,
    status: source.status,
    promoted: Number(source.promoted) || 0,
    totalInCensus: Number(source.totalInCensus) || 0,
    truncated: Boolean(source.truncated),
    share: source.share ?? null,
    lastError: source.lastError || null,
  }));
}

/** The directory plus the book, in the shape the coverage layer reads. */
export function registersPayload() {
  const byCountry = { ...BOOK_BY_COUNTRY };
  const coverageReport = registerCoverage(byCountry);
  return {
    edition: 'published',
    coverage: coverageReport,
    global: GLOBAL_REGISTERS,
    access: REGISTER_ACCESS_TOTALS,
    plan: collectionPlan({ bookByCountry: byCountry }),
    book: {
      byCountry,
      totals: BOOK_TOTALS,
      measuredAt: coverage.totals.generatedAt,
    },
  };
}

export function bookPayload() {
  return {
    edition: 'published',
    totals: BOOK_TOTALS,
    byCountry: { ...BOOK_BY_COUNTRY },
    sources: censusSources(),
    external: coverage.externalCnpj
      ? {
          rows: Number(coverage.externalCnpj.rows) || 0,
          completed: Boolean(coverage.externalCnpj.completed),
        }
      : null,
    measuredAt: coverage.totals.generatedAt,
  };
}

function parseBbox(raw) {
  if (!raw) return null;
  const parts = String(raw)
    .split(',')
    .map((value) => Number(value));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [west, south, east, north] = parts;
  if (west >= east || south >= north) return null;
  return { west, south, east, north };
}

/**
 * One cell per country: the book's rows are only aggregated per country here,
 * so a cell finer than a jurisdiction would be an invented spread. The cell
 * carries the register's own centre, which the directory documents as a place
 * to put a dot — never a distance.
 */
export function clusterCells() {
  return Object.entries(BOOK_BY_COUNTRY)
    .filter(([country, rows]) => rows > 0 && registerFor(country))
    .map(([country, rows]) => {
      const register = registerFor(country);
      return {
        cell: `country:${country}`,
        country,
        register: register.register,
        lat: register.lat,
        lon: register.lon,
        count: rows,
        completeness: null,
      };
    })
    .sort((left, right) => right.count - left.count);
}

export function clustersPayload(searchParams) {
  const zoom = Math.max(0, Math.min(18, Number(searchParams.get('zoom')) || 4));
  const limit = Math.max(
    1,
    Math.min(4000, Number(searchParams.get('limit')) || 600),
  );
  const bbox = parseBbox(searchParams.get('bbox'));
  const all = clusterCells();
  const inView = bbox
    ? all.filter(
        (cell) =>
          cell.lon >= bbox.west &&
          cell.lon <= bbox.east &&
          cell.lat >= bbox.south &&
          cell.lat <= bbox.north,
      )
    : all;
  const clusters = inView.slice(0, limit);
  const placed = all.reduce((sum, cell) => sum + cell.count, 0);
  return {
    edition: 'published',
    zoom,
    // The grid step a per-country aggregate would use at this zoom: the panel
    // prints it, and a step smaller than a country would still draw one cell.
    step: Math.max(0.02, Math.min(180, 180 / 2 ** Math.max(0, zoom))),
    total: inView.reduce((sum, cell) => sum + cell.count, 0),
    count: clusters.length,
    bookRows: BOOK_TOTALS.bookRows,
    // Rows the census counts but that no jurisdiction dot can hold: the global
    // sources and the countries whose register is not in the directory yet.
    unmappedRows: BOOK_TOTALS.bookRows - placed,
    measuredAt: coverage.totals.generatedAt,
    clusters,
  };
}

export function completenessPayload() {
  return {
    edition: 'published',
    totals: BOOK_TOTALS,
    sources: censusSources(),
    measuredAt: coverage.totals.generatedAt,
  };
}

/** Handle one `/api/businesses/...` or `/api/pipeline/businesses/...` request. */
export async function handle(request, url) {
  const owned =
    url.pathname.startsWith(`${PREFIX}/`) ||
    url.pathname.startsWith(`${PIPELINE_PREFIX}/`);
  if (!owned) return null;
  if (request.method !== 'GET')
    return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });

  switch (url.pathname) {
    case `${PREFIX}/registers`:
      return json(registersPayload());
    case `${PREFIX}/book`:
      return json(bookPayload());
    case `${PIPELINE_PREFIX}/clusters`:
      return json(clustersPayload(url.searchParams));
    case `${PIPELINE_PREFIX}/completeness`:
      return json(completenessPayload());
    default:
      return json({ error: 'unknown_business_route' }, 404);
  }
}

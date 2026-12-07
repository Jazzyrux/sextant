/**
 * Country pieces — one interface per country, never a copy of its data.
 *
 * Doctrine, unchanged since the flight radars: we do not swallow a national
 * catalogue, we keep a way to ask a question and get the rows of that question.
 * France is one piece; every country is its own.
 *
 * A piece enters this table only when it answered a real probe
 * (`scripts/probe-eu-pieces.mjs`), with a machine-readable body. Portals that
 * answered 403, 404, 500 or an HTML page are **not** here: they are listed as
 * missing, because a missing piece is information and a fake one is a lie.
 *
 * Four transports, each with the shape its portal actually returns:
 *
 *   mcp    — a Model Context Protocol server (data.gouv.fr)
 *   ckan   — `package_search`: `result.results[]`
 *   udata  — the engine behind data.gouv.fr: `data[]`
 *   dane   — Poland's JSON:API: `data[].attributes`
 *   ee     — Estonia's catalogue: `data[]`, listing only (no free-text search)
 *   hub    — data.europa.eu, which federates all 27 and ignores a country filter
 *
 * Nothing is written to `.gev` by an interrogation: the answer belongs to the
 * caller. Storage is for registers that give company lines, not for search pages.
 */

import { mcpDatasetRecords } from './mcpDataRead.js';

const USER_AGENT = 'Sextant country pieces';
const MAX_LIMIT = 50;

/** The 27 member states, so a missing piece can be named rather than guessed. */
export const EU_COUNTRIES = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR',
  'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
];

/**
 * Verified interfaces. `query` is a working term in the portal's own language —
 * Hungarian does not answer `companies`, it answers `adat`.
 */
export const COUNTRY_PIECES = [
  {
    country: 'FR',
    id: 'fr-datagouv-mcp',
    transport: 'mcp',
    endpoint: 'https://mcp.data.gouv.fr/mcp',
    title: 'data.gouv.fr — MCP officiel',
    licence: 'Licence Ouverte 2.0',
    query: 'entreprises',
  },
  {
    country: 'DE',
    id: 'de-govdata',
    transport: 'ckan',
    endpoint: 'https://www.govdata.de/ckan/api/3/action/package_search',
    title: 'GovData',
    licence: 'DL-DE-BY 2.0',
    query: 'unternehmen',
  },
  {
    country: 'GR',
    id: 'gr-data-gov-gr',
    transport: 'ckan',
    endpoint: 'https://data.gov.gr/api/3/action/package_search',
    title: 'data.gov.gr',
    licence: 'CC BY 4.0',
    query: 'εταιρεία',
  },
  {
    country: 'HU',
    id: 'hu-kozadatportal',
    transport: 'ckan',
    endpoint: 'https://kozadatportal.hu/api/3/action/package_search',
    title: 'Közadatportál',
    licence: 'CC BY 4.0',
    query: 'adat',
  },
  {
    country: 'IE',
    id: 'ie-data-gov-ie',
    transport: 'ckan',
    endpoint: 'https://data.gov.ie/api/3/action/package_search',
    title: 'data.gov.ie',
    licence: 'CC BY 4.0',
    query: 'companies',
  },
  {
    country: 'IT',
    id: 'it-dati-gov-it',
    transport: 'ckan',
    endpoint: 'https://www.dati.gov.it/opendata/api/3/action/package_search',
    title: 'dati.gov.it',
    licence: 'CC BY 4.0',
    query: 'imprese',
  },
  {
    country: 'LV',
    id: 'lv-data-gov-lv',
    transport: 'ckan',
    endpoint: 'https://data.gov.lv/api/3/action/package_search',
    title: 'data.gov.lv',
    licence: 'CC0 1.0',
    query: 'uzņēmumi',
  },
  {
    country: 'RO',
    id: 'ro-data-gov-ro',
    transport: 'ckan',
    endpoint: 'https://data.gov.ro/api/3/action/package_search',
    title: 'data.gov.ro',
    licence: 'CC BY 4.0',
    query: 'companii',
  },
  {
    country: 'SI',
    id: 'si-podatki-gov-si',
    transport: 'ckan',
    endpoint: 'https://podatki.gov.si/api/3/action/package_search',
    title: 'podatki.gov.si',
    licence: 'CC BY 4.0',
    query: 'podjetja',
  },
  {
    country: 'LU',
    id: 'lu-data-public-lu',
    transport: 'udata',
    endpoint: 'https://data.public.lu/api/1/datasets/',
    title: 'data.public.lu',
    licence: 'CC0 1.0',
    query: 'entreprises',
  },
  {
    country: 'PT',
    id: 'pt-dados-gov-pt',
    transport: 'udata',
    endpoint: 'https://dados.gov.pt/api/1/datasets/',
    title: 'dados.gov.pt',
    licence: 'CC BY 4.0',
    query: 'empresas',
  },
  {
    country: 'PL',
    id: 'pl-dane-gov-pl',
    transport: 'dane',
    endpoint: 'https://api.dane.gov.pl/1.4/datasets',
    title: 'dane.gov.pl',
    licence: 'CC BY 4.0',
    query: 'firmy',
  },
  {
    country: 'EE',
    id: 'ee-avaandmed',
    transport: 'ee',
    endpoint: 'https://avaandmed.eesti.ee/api/datasets',
    title: 'avaandmed.eesti.ee',
    licence: 'CC BY 4.0',
    // The catalogue answers a listing; a free-text term returns zero rows, so
    // the piece does not pretend to search.
    search: false,
    query: null,
  },
  {
    country: 'GB',
    id: 'gb-data-gov-uk',
    transport: 'ckan',
    endpoint: 'https://data.gov.uk/api/3/action/package_search',
    title: 'data.gov.uk',
    licence: 'Open Government Licence 3.0',
    query: 'companies',
  },
  {
    country: 'CA',
    id: 'ca-open-canada',
    transport: 'ckan',
    endpoint: 'https://open.canada.ca/data/api/3/action/package_search',
    title: 'Open Government Canada',
    licence: 'Open Government Licence – Canada 2.0',
    query: 'companies',
  },
  {
    // The European hub is not a country: it federates the 27 catalogues and
    // ignores a `country` filter (same 17 877 answers for every code tested).
    country: 'EU',
    id: 'eu-data-europa-hub',
    transport: 'hub',
    endpoint: 'https://data.europa.eu/api/hub/search/search',
    title: 'data.europa.eu — hub européen',
    licence: 'CC BY 4.0',
    query: 'companies',
    federates: EU_COUNTRIES,
  },
];

/** A title can be a string, a `[{_value}]` list, or a language map. */
export function stringOf(value) {
  if (value == null) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const text = stringOf(typeof entry === 'object' ? entry?._value ?? entry?.value : entry);
      if (text) return text;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const language of ['fr', 'en', 'de', 'it', 'nl', 'pl', 'pt', 'lv', 'ro', 'sl', 'el', 'hu', 'et']) {
      if (value[language]) return stringOf(value[language]);
    }
    const first = Object.values(value).find((entry) => stringOf(entry));
    return first ? stringOf(first) : null;
  }
  return String(value);
}

/** The piece for one country, or null. A country without a piece says so. */
export function pieceFor(country) {
  const code = String(country || '').toUpperCase();
  return COUNTRY_PIECES.find((piece) => piece.country === code) || null;
}

/** What the layer can show: pieces and the member states still without one. */
export function piecesStatus() {
  const withPiece = new Set(
    COUNTRY_PIECES.filter((piece) => EU_COUNTRIES.includes(piece.country)).map(
      (piece) => piece.country,
    ),
  );
  return {
    available: true,
    pieces: COUNTRY_PIECES.map((piece) => ({
      country: piece.country,
      id: piece.id,
      title: piece.title,
      transport: piece.transport,
      endpoint: piece.endpoint,
      licence: piece.licence,
      search: piece.search !== false,
      defaultQuery: piece.query,
    })),
    countries: COUNTRY_PIECES.filter((piece) => piece.country !== 'EU').length,
    eu: {
      members: EU_COUNTRIES.length,
      withPiece: withPiece.size,
      missing: EU_COUNTRIES.filter((code) => !withPiece.has(code)),
    },
    transports: COUNTRY_PIECES.reduce((totals, piece) => {
      totals[piece.transport] = (totals[piece.transport] || 0) + 1;
      return totals;
    }, {}),
  };
}

/** One CKAN dataset, described by what the portal publishes. `base` is the
 * portal's own origin — a Canadian row does not get a data.gov.uk link. */
export function ckanPieceRow(dataset, base = '') {
  if (!dataset?.id && !dataset?.name) return null;
  const organisation =
    dataset.organization?.title ||
    dataset.organization?.name ||
    stringOf(dataset.publisher) ||
    null;
  const resources = Array.isArray(dataset.resources) ? dataset.resources : [];
  const slug = dataset.name || dataset.id;
  return {
    id: String(dataset.id || dataset.name),
    name: stringOf(dataset.title) || String(dataset.name || ''),
    organisation: organisation ? String(organisation).slice(0, 160) : null,
    resources: resources.length,
    updated: dataset.metadata_modified || null,
    url: base ? `${base}/dataset/${slug}` : null,
  };
}

function originOf(endpoint) {
  return String(endpoint || '').replace(/\/api\/.*$/, '').replace(/\/$/, '');
}

/** The URL one transport expects, from the piece itself. */
export function pieceUrl(piece, { query, limit } = {}) {
  const q = encodeURIComponent(String(query || ''));
  switch (piece.transport) {
    case 'ckan':
      return `${piece.endpoint}?q=${q}&rows=${limit}`;
    case 'udata':
      return `${piece.endpoint}?q=${q}&page_size=${limit}`;
    case 'dane':
      return `${piece.endpoint}?q=${q}&per_page=${limit}`;
    case 'hub':
      return `${piece.endpoint}?q=${q}&limit=${limit}`;
    case 'ee':
      return `${piece.endpoint}?limit=${limit}`;
    case 'mcp':
      return piece.endpoint;
    default:
      return piece.endpoint;
  }
}

/** The list of dataset records inside a portal's answer. */
export function recordsOf(payload, transport) {
  if (transport === 'ckan' || transport === 'hub') {
    const list = payload?.result?.results;
    return Array.isArray(list) ? list : null;
  }
  if (transport === 'dane' || transport === 'ee' || transport === 'udata') {
    const list = payload?.data;
    return Array.isArray(list) ? list : null;
  }
  return null;
}

function rowOf(transport, record, piece) {
  const base = originOf(piece.endpoint);
  if (transport === 'ckan') return ckanPieceRow(record, base);
  if (transport === 'dane') {
    const attributes = record?.attributes || {};
    const id = record?.id ?? attributes.id;
    if (!id) return null;
    return {
      id: String(id),
      name: stringOf(attributes.title) || null,
      organisation: stringOf(attributes.institution?.name) || null,
      resources: null,
      updated: attributes.modified || null,
      url: attributes.slug || attributes.path ? `${base}/dataset/${attributes.slug || attributes.path}` : null,
    };
  }
  if (transport === 'hub') {
    const id = stringOf(record?.identifier) || record?.id || null;
    if (!id) return null;
    return {
      id: String(id),
      name: stringOf(record?.title),
      organisation: stringOf(record?.publisher?.name) || null,
      resources: Array.isArray(record?.distributions) ? record.distributions.length : null,
      updated: null,
      url: record?.id ? `https://data.europa.eu/data/datasets/${record.id}` : null,
    };
  }
  // udata and the Estonian catalogue both answer `data[]` with id + title.
  const id = record?.id;
  if (!id) return null;
  return {
    id: String(id),
    name: stringOf(record?.title || record?.titleEn),
    organisation:
      stringOf(record?.organization?.name) ||
      stringOf(record?.organization) ||
      null,
    resources: Array.isArray(record?.resources) ? record.resources.length : null,
    updated: record?.last_modified || record?.updatedAt || null,
    url: `${base}/datasets/${record.slug || id}/`,
  };
}

async function interrogateHttp(piece, { query, limit, fetchImpl }) {
  const url = pieceUrl(piece, { query, limit });
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    return { ok: false, url, reason: `transport : ${String(error?.message || error).slice(0, 120)}` };
  }
  if (!response.ok) return { ok: false, url, reason: `HTTP ${response.status}` };
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, url, reason: 'réponse non JSON' };
  }
  if (payload?.success === false)
    return { ok: false, url, reason: String(payload?.error?.message || 'requête refusée').slice(0, 160) };
  const list = recordsOf(payload, piece.transport);
  if (!list) return { ok: false, url, reason: 'aucun résultat dans la réponse' };
  const records = list
    .map((record) => rowOf(piece.transport, record, piece))
    .filter(Boolean);
  const total =
    Number(payload?.result?.count) ||
    Number(payload?.meta?.total) ||
    Number(payload?.count) ||
    records.length;
  return { ok: true, format: piece.transport, url, total, records };
}

async function interrogateMcp(piece, { query, limit, fetchImpl }) {
  const read = await mcpDatasetRecords({
    endpoint: piece.endpoint,
    query,
    pageSize: limit,
    fetchImpl,
  });
  if (!read.ok) return { ok: false, url: piece.endpoint, reason: read.reason };
  return {
    ok: true,
    format: read.format,
    tool: read.tool,
    url: piece.endpoint,
    total: read.records.length,
    records: read.records,
  };
}

/**
 * Ask one country's piece one question. No ingest, no snapshot: the rows come
 * back to the caller and nothing is written.
 */
export async function interrogatePiece({
  country,
  query = null,
  limit = 20,
  fetchImpl = globalThis.fetch,
} = {}) {
  const piece = pieceFor(country);
  if (!piece)
    return {
      ok: false,
      country: String(country || '').toUpperCase(),
      reason: 'Aucune pièce pour ce pays',
    };
  const asked = piece.search === false ? null : String(query || piece.query || '').trim().slice(0, 120);
  const capped = Math.max(1, Math.min(Number(limit) || 20, MAX_LIMIT));
  const answer =
    piece.transport === 'mcp'
      ? await interrogateMcp(piece, { query: asked || piece.query || '', limit: capped, fetchImpl })
      : await interrogateHttp(piece, { query: asked || '', limit: capped, fetchImpl });
  return {
    ...answer,
    country: piece.country,
    piece: piece.id,
    title: piece.title,
    transport: piece.transport,
    licence: piece.licence,
    query: asked,
    count: answer.ok ? answer.records.slice(0, capped).length : 0,
    rows: answer.ok ? answer.records.slice(0, capped) : [],
  };
}

/**
 * Read a `revit-mcp` bridge from the browser, over Streamable HTTP.
 *
 * The bridge belongs to the operator's Revit installation, not to this app: the
 * address comes from the page (`?revit=`), from the built environment, or from
 * what the operator stored in this browser — never from a default host. Three
 * outcomes are distinct and the view shows them: a bridge that answers, a bridge
 * that answers without geometry (`sans-geometrie`, no volume is invented), and a
 * bridge that cannot be reached (`pont-injoignable`, with the reason).
 *
 * One JSON-RPC message per POST, answered either as JSON or as a single
 * `text/event-stream` event, which is what the protocol allows.
 */

export const PONT_INJOIGNABLE = 'pont-injoignable';
export const PONT_REFUS = 'pont-refus';
export const PONT_INVALIDE = 'pont-invalide';

/** The localStorage key the view writes when the operator sets an address. */
export const CLE_PONT = 'sextant.revit.pont';

/** The address to read, in order: page query, built environment, this browser. */
export function adressePont({
  recherche = globalThis.location?.search ?? '',
  env = import.meta.env ?? {},
  magasin = globalThis.localStorage ?? null,
} = {}) {
  const fromQuery = new URLSearchParams(String(recherche)).get('revit');
  if (fromQuery && fromQuery.trim()) return fromQuery.trim();
  const built = env?.VITE_REVIT_MCP_URL;
  if (typeof built === 'string' && built.trim()) return built.trim();
  try {
    const stored = magasin?.getItem?.(CLE_PONT);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // A browser that refuses storage is a browser with no stored address.
  }
  return null;
}

/** `http(s)://host[:port]/path` only; anything else is not a bridge address. */
export function adresseValide(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

/** The JSON body of an MCP answer, whether it came as JSON or as one SSE event. */
async function lireReponse(response, id) {
  const type = String(response.headers?.get?.('content-type') || '');
  const text = await response.text();
  if (!type.includes('text/event-stream')) {
    const body = text ? JSON.parse(text) : null;
    return matchId(body, id);
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload) continue;
    let body;
    try {
      body = JSON.parse(payload);
    } catch {
      continue;
    }
    const matched = matchId(body, id);
    if (matched) return matched;
  }
  return null;
}

function matchId(body, id) {
  if (!body) return null;
  if (Array.isArray(body))
    return body.find((entry) => entry?.id === id) ?? null;
  return body.id === id || body.id === undefined || body.id === null
    ? body
    : null;
}

/**
 * Open the bridge, list its tools, and read its elements and geometry.
 *
 * @param {string} address
 * @param {{fetchImpl?: typeof fetch, signal?: AbortSignal, limit?: number}} [options]
 * @returns {Promise<{
 *   ok: boolean,
 *   motif: string|null,
 *   detail: string|null,
 *   url: string|null,
 *   outils: string[],
 *   elements: object[],
 *   geometrie: object|null,
 * }>}
 */
export async function lirePontRevit(
  address,
  { fetchImpl = globalThis.fetch, signal, limit = 500 } = {},
) {
  const url = adresseValide(address);
  const vide = {
    ok: false,
    motif: null,
    detail: null,
    url: null,
    outils: [],
    elements: [],
    geometrie: null,
  };
  if (!url)
    return {
      ...vide,
      motif: PONT_INVALIDE,
      detail: 'Aucune adresse de pont Revit configurée.',
    };
  if (typeof fetchImpl !== 'function')
    return {
      ...vide,
      url: url.href,
      motif: PONT_INJOIGNABLE,
      detail: 'fetch indisponible dans cet environnement.',
    };

  let session = null;
  let nextId = 1;
  const call = async (method, params, { notify = false } = {}) => {
    const id = notify ? undefined : nextId++;
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };
    if (session) headers['mcp-session-id'] = session;
    let response;
    try {
      response = await fetchImpl(url.href, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          ...(notify ? {} : { id }),
          method,
          params,
        }),
        signal,
      });
    } catch (error) {
      throw Object.assign(
        new Error(`Pont Revit injoignable : ${error?.message ?? error}`),
        {
          motif: PONT_INJOIGNABLE,
        },
      );
    }
    const assigned = response.headers?.get?.('mcp-session-id');
    if (assigned) session = assigned;
    if (notify) return null;
    if (response.status === 401 || response.status === 403)
      throw Object.assign(
        new Error(
          `Pont Revit : authentification requise (${response.status}).`,
        ),
        { motif: PONT_REFUS },
      );
    if (!response.ok)
      throw Object.assign(
        new Error(`Pont Revit : réponse ${response.status}.`),
        {
          motif: PONT_INJOIGNABLE,
        },
      );
    const body = await lireReponse(response, id);
    if (!body)
      throw Object.assign(new Error('Pont Revit : réponse illisible.'), {
        motif: PONT_INJOIGNABLE,
      });
    if (body.error)
      throw Object.assign(
        new Error(`Pont Revit : ${body.error.message ?? 'erreur JSON-RPC'}.`),
        { motif: PONT_INJOIGNABLE },
      );
    return body.result ?? null;
  };

  try {
    await call('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'sextant-revit-3d', version: '1.0.0' },
    });
    await call('notifications/initialized', {}, { notify: true });
    const listed = await call('tools/list', {});
    const outils = (Array.isArray(listed?.tools) ? listed.tools : []).map(
      (tool) => String(tool?.name ?? ''),
    );
    if (!outils.includes('get_elements') && !outils.includes('get_geometry'))
      return {
        ...vide,
        url: url.href,
        motif: PONT_REFUS,
        detail: `Le pont ne publie ni \`get_elements\` ni \`get_geometry\` (outils : ${outils.join(', ') || 'aucun'}).`,
      };

    const elements = outils.includes('get_elements')
      ? records(
          await call('tools/call', {
            name: 'get_elements',
            arguments: { limit },
          }),
        )
      : [];
    const geometrie = outils.includes('get_geometry')
      ? structured(
          await call('tools/call', { name: 'get_geometry', arguments: {} }),
        )
      : null;

    return {
      ok: true,
      motif: null,
      detail: null,
      url: url.href,
      outils,
      elements,
      geometrie,
    };
  } catch (error) {
    return {
      ...vide,
      url: url.href,
      motif: error?.motif ?? PONT_INJOIGNABLE,
      detail: String(error?.message ?? error),
    };
  }
}

/** The rows a tool answer carries: `structuredContent`, or the JSON in its text. */
export function records(result) {
  const payload = structured(result);
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  for (const key of ['results', 'elements', 'rows', 'items']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

/** The object a tool answer carries, decoded from `structuredContent` or text. */
export function structured(result) {
  if (!result || typeof result !== 'object') return null;
  if (result.structuredContent && typeof result.structuredContent === 'object')
    return result.structuredContent;
  const text = (Array.isArray(result.content) ? result.content : [])
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

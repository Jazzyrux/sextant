import { companiesFromRows, findRows } from './companyRows.js';
import { McpError, openMcpSession } from './mcpClient.js';
import { headerFor } from './mcpTokens.js';

/**
 * MCP integration — call a discovered server and keep what it returns.
 *
 * The integration army used to park every MCP server with "connecteur dédié
 * requis" without ever contacting it. This module opens the session, lists the
 * tools, calls the one that looks like a data lookup, and maps the records it
 * returns into companies. A token-protected server is reported as such (401),
 * not as an unknown failure.
 */

const DATA_TOOL =
  /(search|find|list|query|lookup|companies|company|business|businesses|organi[sz]ations?|entities|records|catalog|dataset)/i;

/**
 * What a 401 announced, in a form the token agent can ask for.
 *
 * `WWW-Authenticate: Bearer realm="mcp", resource_metadata="https://…"` says
 * the scheme, the realm and where the token is issued; keeping those three
 * turns "authentication required" into a request somebody can answer.
 */
export function parseAuthChallenge(challenge) {
  const text = String(challenge || '').trim();
  if (!text) return null;
  return {
    scheme: /^([A-Za-z][A-Za-z0-9_-]*)/.exec(text)?.[1] || null,
    realm: /realm="([^"]*)"/i.exec(text)?.[1] || null,
    resourceMetadata: /resource_metadata="([^"]*)"/i.exec(text)?.[1] || null,
    challenge: text.slice(0, 240),
  };
}

function argumentsFor(tool, fallbackQuery) {
  const schema = tool?.inputSchema || tool?.input_schema || {};
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const args = {};
  for (const key of required) {
    const definition = properties[key] || {};
    const type = definition.type || 'string';
    if (type === 'string')
      args[key] = Array.isArray(definition.enum) && definition.enum.length
        ? definition.enum[0]
        : fallbackQuery;
    else if (type === 'number' || type === 'integer')
      args[key] = Number.isFinite(definition.minimum) ? definition.minimum : 1;
    else if (type === 'boolean') args[key] = true;
    else if (type === 'array') args[key] = [];
    else args[key] = fallbackQuery;
  }
  return args;
}

/**
 * @returns {Promise<{ok: boolean, companies?: object[], reason?: string,
 *   tool?: string, tools?: number, server?: object}>}
 */
export async function integrateMcpCandidate(
  candidate,
  { fetchImpl = globalThis.fetch, maxTools = 2, signal = null, auth = null } = {},
) {
  const endpoint = candidate?.endpoint;
  if (!endpoint)
    return { ok: false, verdict: 'endpoint', reason: 'Aucun endpoint MCP' };
  if (!/^https?:\/\//i.test(String(endpoint)))
    return { ok: false, verdict: 'endpoint', reason: 'Endpoint MCP non HTTP' };

  let session;
  try {
    session = await openMcpSession(endpoint, {
      fetchImpl,
      signal,
      authHeader: headerFor(auth),
    });
  } catch (error) {
    const status = error instanceof McpError ? error.status : null;
    if ([401, 403].includes(status))
      return {
        ok: false,
        verdict: 'token',
        auth: parseAuthChallenge(error?.challenge),
        reason: `Serveur MCP : authentification requise (${status})${
          auth ? ' — le jeton du coffre a été refusé' : ''
        }`,
      };
    // A deadline, a refused socket, a 5xx or a rate limit is not a verdict:
    // the army gives the candidate back instead of parking it as "needs a
    // connector". A 4xx other than 408/429 is an endpoint that will not answer
    // the same request tomorrow either.
    const transient =
      Boolean(error?.transient) ||
      [408, 429].includes(status) ||
      (Number.isFinite(status) && status >= 500);
    if (transient)
      return {
        ok: false,
        transient: true,
        verdict: 'transient',
        reason: `MCP injoignable (${error?.code || (status ? `HTTP ${status}` : 'réseau')}) : ${String(
          error?.message || error,
        ).slice(0, 120)}`,
      };
    return {
      ok: false,
      verdict: 'endpoint',
      reason: `MCP injoignable : ${String(error?.message || error).slice(0, 140)}`,
    };
  }

  if (!session.tools.length)
    return {
      ok: false,
      verdict: 'empty',
      reason: 'Serveur MCP : aucun outil exposé',
      server: session.server,
    };

  const query =
    candidate.country && candidate.country !== 'GLOBAL'
      ? String(candidate.title || 'company').slice(0, 80)
      : 'company';
  const tools = session.tools
    .filter((tool) => DATA_TOOL.test(`${tool?.name || ''} ${tool?.description || ''}`))
    .slice(0, Math.max(1, maxTools));

  if (!tools.length)
    return {
      ok: false,
      verdict: 'shape',
      reason: `Serveur MCP : ${session.tools.length} outil(s), aucun orienté données`,
      tools: session.tools.length,
      server: session.server,
    };

  let lastError = null;
  for (const tool of tools) {
    const args = argumentsFor(tool, query);
    let answer;
    try {
      answer = await session.call(tool.name, args);
    } catch (error) {
      lastError = String(error?.message || error).slice(0, 120);
      continue;
    }
    if (!answer.ok) {
      lastError = answer.error;
      continue;
    }
    const rows = findRows(answer.result);
    const companies = companiesFromRows(rows, {
      source: 'mcp',
      country: /^[A-Z]{2}$/.test(String(candidate.country || ''))
        ? candidate.country
        : null,
      sector: null,
      requireEvidence: true,
    });
    if (companies.length)
      return {
        ok: true,
        companies,
        tool: tool.name,
        tools: session.tools.length,
        server: session.server,
      };
    lastError = lastError || 'aucune ligne exploitable';
  }

  return {
    ok: false,
    verdict: 'no-rows',
    reason: `Serveur MCP : ${session.tools.length} outil(s) — ${String(
      lastError || 'aucun résultat',
    ).slice(0, 120)}`,
    tools: session.tools.length,
    server: session.server,
  };
}

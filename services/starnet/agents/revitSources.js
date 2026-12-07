/**
 * Revit / BIM access, as a source family.
 *
 * An Autodesk Revit model is not readable by this server on its own. What a
 * Revit installation can expose is an MCP bridge (`revit-mcp` and its peers)
 * that runs beside Revit and answers the Model Context Protocol over
 * streamable HTTP. This module catalogues what such a bridge can deliver — one
 * entry per capability, never one entry per model — and probes it for real:
 * open the session, list the tools, call the tool that reads model data, and
 * count the rows that actually came back.
 *
 * Nothing here invents an element, a level or a sheet. An unreachable bridge
 * is `needs-config`, a refused one is `token`, a bridge that answers with no
 * rows is `empty`, and no coordinate is ever synthesised: a Revit element
 * without a published position stays without one.
 */

import { McpError, openMcpSession } from './mcpClient.js';
import { argumentsFor, recordsFromToolResult } from './mcpDataRead.js';

export const REVIT_AUDIT_DATE = '2026-12-06';

/** The only variable that points at a bridge; no default, no invented host. */
export const REVIT_ENV = Object.freeze(['GEV_REVIT_MCP_URL']);

const LICENCE = 'conditions Autodesk Revit';
const OPERATOR = 'Autodesk Revit — pont MCP';
const ACCESS = 'mcp-bridge';

const capability = (id, label, provides, note) =>
  Object.freeze({
    id,
    label,
    access: ACCESS,
    licence: LICENCE,
    operator: OPERATOR,
    requires: REVIT_ENV,
    provides: Object.freeze(provides),
    note,
  });

/**
 * One entry per capability a `revit-mcp` bridge exposes as a tool. The labels
 * are what an operator sees; `provides` is what the records carry, not a
 * promise that a given model contains any of it.
 */
export const REVIT_SOURCES = Object.freeze([
  capability(
    'model',
    'Modèle Revit — informations projet',
    ['projectName', 'projectNumber', 'address', 'author', 'units'],
    'L’outil de projet du pont (nom, numéro, adresse, unités). Aucune donnée si le pont ne l’expose pas.',
  ),
  capability(
    'elements',
    'Éléments du modèle',
    [
      'elementId',
      'uniqueId',
      'category',
      'family',
      'type',
      'level',
      'workset',
    ],
    'Le cœur du pont : les éléments réellement présents dans le modèle ouvert, avec leur catégorie et leur niveau.',
  ),
  capability(
    'categories',
    'Catégories et types',
    ['category', 'familyName', 'typeName', 'count'],
    'Inventaire des catégories et types chargés, pour savoir ce que le modèle contient avant de lire les éléments.',
  ),
  capability(
    'parameters',
    'Paramètres et propriétés',
    ['elementId', 'parameterName', 'value', 'unit', 'isShared'],
    'Paramètres d’éléments ou de types. Une valeur absente reste absente ; rien n’est complété par défaut.',
  ),
  capability(
    'levels',
    'Niveaux et hauteurs',
    ['levelName', 'elevation', 'elementCount'],
    'Niveaux du modèle et leur élévation en unités du projet. Aucune hauteur n’est convertie sans unité publiée.',
  ),
  capability(
    'rooms',
    'Pièces et surfaces',
    ['roomNumber', 'roomName', 'level', 'area', 'boundary'],
    'Pièces, surfaces et niveau. Une pièce non placée ou non close est signalée, jamais déplacée.',
  ),
  capability(
    'sheets',
    'Feuilles et vues',
    ['sheetNumber', 'sheetName', 'viewName', 'scale'],
    'Feuilles de publication et vues qu’elles portent, avec leur échelle quand le pont la rend.',
  ),
  capability(
    'schedules',
    'Nomenclatures',
    ['scheduleName', 'rows', 'fields'],
    'Nomenclatures du modèle : champs déclarés et lignes calculées par Revit, pas recalculées ici.',
  ),
  capability(
    'families',
    'Familles et types chargés',
    ['familyName', 'category', 'typeCount', 'isInPlace'],
    'Familles chargées dans le projet et nombre de types. Une famille absente n’est pas inventée.',
  ),
]);

/** The configured bridge origin, or null. Trimmed so a stray space cannot
 * become a host. */
export function revitEndpoint(env = process.env) {
  const raw = env?.GEV_REVIT_MCP_URL;
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value || null;
}

/** `ready` once a bridge is configured; `needs-config` before, never `verified`:
 * a configured URL is not a model that answered. */
export function revitStatus(env = process.env) {
  return revitEndpoint(env) ? 'ready' : 'needs-config';
}

/** The catalogue resolved against the current environment. */
export function revitSources(env = process.env) {
  const endpoint = revitEndpoint(env);
  const status = endpoint ? 'ready' : 'needs-config';
  return REVIT_SOURCES.map((source) =>
    Object.freeze({ ...source, endpoint, status }),
  );
}

const REVIT_DATA_TOOL =
  /(elements?|model|rooms?|sheets?|schedules?|levels?|families|parameters?|query|list|get|read)/i;

/**
 * The tool that reads the model, whatever the bridge named it. A preferred name
 * (`get_elements`, `model_info`) wins, then any tool with a declared schema;
 * a tool with no argument at all is the last resort, not the first.
 */
export function pickRevitTool(tools = []) {
  const named = tools.filter((tool) => tool && typeof tool.name === 'string');
  const withSchema = named.filter(
    (tool) => Object.keys(tool.inputSchema?.properties || {}).length > 0,
  );
  const pool = withSchema.length ? withSchema : named;
  return (
    pool.find((tool) => /elements?|model/i.test(tool.name)) ||
    pool.find((tool) => REVIT_DATA_TOOL.test(tool.name)) ||
    pool[0] ||
    null
  );
}

function healthOf({
  ok,
  verdict,
  status = 0,
  ms,
  detail,
  tools = 0,
  tool = null,
  records = 0,
  format = null,
  challenge = null,
}) {
  return {
    ok,
    verdict,
    status,
    ms,
    detail: String(detail || '').slice(0, 180),
    tools,
    tool,
    records,
    format,
    ...(challenge ? { challenge } : {}),
    checkedAt: Date.now(),
  };
}

/**
 * Connect to the configured bridge and actually read the model.
 *
 * @returns {Promise<{ok: boolean, verdict: 'data'|'empty'|'token'|'transient'|
 *   'endpoint'|'needs-config', status: number, ms: number, tools: number,
 *   tool: string|null, records: number, detail: string}>}
 */
export async function probeRevit({
  env = process.env,
  endpoint = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  query = null,
  pageSize = 100,
  timeoutMs = 12_000,
} = {}) {
  // The entry's own endpoint wins over the variable: a source is probed where
  // it says it lives, so one changed entry cannot hide behind the environment.
  const target = String(endpoint || '').trim() || revitEndpoint(env);
  if (!target)
    return healthOf({
      ok: false,
      verdict: 'needs-config',
      detail: 'GEV_REVIT_MCP_URL absent : aucun pont Revit configuré',
    });
  if (!/^https?:\/\//i.test(target))
    return healthOf({
      ok: false,
      verdict: 'endpoint',
      detail: 'GEV_REVIT_MCP_URL n’est pas une URL HTTP',
    });

  const started = Date.now();
  let session;
  try {
    session = await openMcpSession(target, {
      fetchImpl,
      signal,
      timeoutMs,
    });
  } catch (error) {
    const status = error instanceof McpError ? Number(error.status) || 0 : 0;
    const message = String(error?.message || error);
    if ([401, 403].includes(status))
      return healthOf({
        ok: false,
        verdict: 'token',
        status,
        ms: Date.now() - started,
        detail: `Pont Revit : authentification requise (${status})`,
        challenge: error?.challenge || null,
      });
    if (error?.transient)
      return healthOf({
        ok: false,
        verdict: 'transient',
        status,
        ms: Date.now() - started,
        detail: `Pont Revit injoignable (${error?.code || 'réseau'}) : ${message}`,
      });
    return healthOf({
      ok: false,
      verdict: 'endpoint',
      status,
      ms: Date.now() - started,
      detail: `Pont Revit injoignable : ${message}`,
    });
  }

  const tools = (session.tools || []).length;
  if (!tools)
    return healthOf({
      ok: false,
      verdict: 'empty',
      ms: Date.now() - started,
      detail: 'Pont Revit : aucun outil exposé',
      tools,
    });

  const tool = pickRevitTool(session.tools);
  if (!tool)
    return healthOf({
      ok: false,
      verdict: 'empty',
      ms: Date.now() - started,
      detail: 'Pont Revit : aucun outil de lecture nommé',
      tools,
    });

  const args = argumentsFor(tool, { query, pageSize });
  let answer;
  try {
    answer = await session.call(tool.name, args);
  } catch (error) {
    return healthOf({
      ok: false,
      verdict: error?.transient ? 'transient' : 'endpoint',
      ms: Date.now() - started,
      detail: `Appel ${tool.name} interrompu : ${String(
        error?.message || error,
      ).slice(0, 120)}`,
      tools,
      tool: tool.name,
    });
  }
  if (!answer.ok)
    return healthOf({
      ok: false,
      verdict: 'endpoint',
      status: Number(answer.status) || 0,
      ms: Date.now() - started,
      detail: String(answer.error || 'appel MCP refusé'),
      tools,
      tool: tool.name,
    });

  const { records, format } = recordsFromToolResult(answer.result);
  if (!records.length)
    return healthOf({
      ok: false,
      verdict: 'empty',
      ms: Date.now() - started,
      detail: `L’outil ${tool.name} n’a rendu aucune ligne lisible`,
      tools,
      tool: tool.name,
      format,
    });

  return healthOf({
    ok: true,
    verdict: 'data',
    status: 200,
    ms: Date.now() - started,
    detail: `${records.length} ligne(s) lue(s) via ${tool.name}`,
    tools,
    tool: tool.name,
    records: records.length,
    format,
  });
}

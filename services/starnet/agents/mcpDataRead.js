/**
 * Read rows from a data MCP server, not just its tool list.
 *
 * The official data.gouv.fr MCP (`https://mcp.data.gouv.fr/mcp`) answers
 * `search_datasets` with a human report, not JSON:
 *
 *   Found 1567 dataset(s) for query: 'entreprises'
 *   1. Base Sirene des entreprises et de leurs établissements (SIREN, SIRET)
 *      ID: 5b7ffc618b4c4169d30727e0
 *      Organization: Institut national de la statistique…
 *      Resources: 24
 *      URL: https://www.data.gouv.fr/datasets/…
 *
 * So this module does two things the generic recipe never did: it reads the
 * report format as well as JSON answers, and it hands back records that carry
 * an official identifier — the only shape our register rule accepts. Nothing is
 * reconstructed: a block without an `ID:` line is not a row.
 */

import { openMcpSession } from './mcpClient.js';

const FIELD = /^([A-Za-zÀ-ÿ][\w À-ÿ/()'-]{0,40}):\s*(.*)$/;
const QUERY_KEYS = ['query', 'q', 'search', 'keyword', 'keywords', 'term', 'text'];
const PAGE_KEYS = ['page_size', 'pageSize', 'limit', 'per_page', 'size'];
const DATA_TOOL = /^(search_datasets|search_data|search|query|find|list)/i;

function numberOrNull(value) {
  const parsed = Number(String(value ?? '').replace(/[^\d]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * The report format, block by block. A title may wrap on several lines before
 * the first `Key: value`; those lines are the title, not a description.
 */
export function parseDatasetReport(text) {
  const source = String(text || '');
  const rows = [];
  for (const block of source.split(/\r?\n(?=\s*\d+\.\s)/)) {
    const numbered = /^\s*\d+\.\s*/.test(block);
    if (!numbered) continue;
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const fields = {};
    const title = [];
    let seenField = false;
    for (const line of lines) {
      const cleaned = line.replace(/^\s*\d+\.\s*/, '');
      const match = FIELD.exec(cleaned);
      if (match) {
        seenField = true;
        const key = match[1].toLowerCase().trim();
        if (!(key in fields)) fields[key] = match[2].trim();
        continue;
      }
      // Before any field, text is part of the title; after, it is prose we
      // cannot attribute, so it is dropped rather than guessed.
      if (!seenField) title.push(cleaned);
    }
    const id = fields.id || fields.siren || fields.siret || null;
    const name = title.join(' ').trim() || fields.title || fields.name || null;
    if (!id || !name) continue;
    rows.push({
      id,
      name,
      organisation: fields.organization || fields.organisation || null,
      resources: numberOrNull(fields.resources),
      url: fields.url || null,
    });
  }
  return rows;
}

/** JSON when the server answers JSON, report text otherwise. */
export function recordsFromToolResult(result) {
  const chunks = [];
  if (Array.isArray(result?.content)) {
    for (const entry of result.content) {
      if (entry?.type === 'text' && entry.text) chunks.push(String(entry.text));
    }
  }
  const structured = result?.structuredContent;
  if (structured && typeof structured === 'object') {
    for (const value of Object.values(structured)) {
      if (typeof value === 'string') chunks.push(value);
    }
  }
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const payload = JSON.parse(trimmed);
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.results)
            ? payload.results
            : Array.isArray(payload?.data)
              ? payload.data
              : Array.isArray(payload?.items)
                ? payload.items
                : null;
        if (list) return { records: list, format: 'json' };
      } catch {
        // Not JSON: the report parser below reads it.
      }
    }
    const rows = parseDatasetReport(chunk);
    if (rows.length) return { records: rows, format: 'report' };
  }
  return { records: [], format: 'unknown' };
}

/** The tool that actually searches data, whatever the server called it. */
export function pickSearchTool(tools = []) {
  const usable = tools.filter((tool) => {
    const properties = tool?.inputSchema?.properties || {};
    return Object.keys(properties).length > 0;
  });
  const preferred = usable.find((tool) => /search_datasets|search_data/i.test(tool.name));
  return preferred || usable.find((tool) => DATA_TOOL.test(tool.name)) || usable[0] || null;
}

/** Arguments built from the tool's own schema — a name it does not declare is
 * not sent, so a stricter server does not refuse the whole call. */
export function argumentsFor(tool, { query, pageSize = 100 } = {}) {
  const properties = tool?.inputSchema?.properties || {};
  const args = {};
  const queryKey = Object.keys(properties).find((key) => QUERY_KEYS.includes(key));
  if (queryKey && query) args[queryKey] = String(query);
  const pageKey = Object.keys(properties).find((key) => PAGE_KEYS.includes(key));
  if (pageKey) {
    const maximum = Number(properties[pageKey]?.maximum);
    const value = Number.isFinite(maximum) && maximum > 0 ? Math.min(pageSize, maximum) : pageSize;
    args[pageKey] = value;
  }
  return args;
}

/**
 * Query one data MCP server and return records with an official identifier.
 * `session` lets a caller reuse an open session for several queries.
 */
export async function mcpDatasetRecords({
  endpoint,
  query = 'entreprises',
  pageSize = 100,
  fetchImpl = globalThis.fetch,
  timeoutMs = 40_000,
  session = null,
} = {}) {
  if (!endpoint) return { ok: false, reason: 'Aucun endpoint MCP' };
  let opened = session;
  if (!opened) {
    try {
      opened = await openMcpSession(endpoint, { fetchImpl, timeoutMs });
    } catch (error) {
      return {
        ok: false,
        reason: String(error?.message || 'session MCP impossible').slice(0, 160),
        status: error?.status || null,
      };
    }
  }
  const tool = pickSearchTool(opened.tools || []);
  if (!tool) return { ok: false, reason: 'Aucun outil de recherche dans ce serveur MCP' };
  const args = argumentsFor(tool, { query, pageSize });
  let answer;
  try {
    answer = await opened.call(tool.name, args);
  } catch (error) {
    // A deadline inside a call is a readable reason, not an uncaught abort.
    return {
      ok: false,
      tool: tool.name,
      reason: String(error?.message || 'appel MCP interrompu').slice(0, 160),
    };
  }
  if (!answer.ok)
    return { ok: false, reason: String(answer.error || 'appel MCP refusé').slice(0, 160), tool: tool.name };
  const { records, format } = recordsFromToolResult(answer.result);
  if (!records.length)
    return {
      ok: false,
      reason: `L’outil ${tool.name} n’a rendu aucune ligne lisible`,
      tool: tool.name,
      format,
    };
  return {
    ok: true,
    tool: tool.name,
    args,
    format,
    records,
    server: opened.server?.name || null,
    tools: (opened.tools || []).length,
    session: opened,
  };
}

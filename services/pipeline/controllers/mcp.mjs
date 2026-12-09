/* Couche 4 — contrôleurs du MCP pipeline. Aucune règle métier. */

import { sendJson, readBody } from '../http/json.mjs';
import {
  listSources,
  mcpCallTool,
  mcpHandle,
  mcpOverview,
} from '../services/mcp.mjs';

export function mcpInfo(req, res) {
  return sendJson(res, 200, mcpOverview());
}

export async function mcpCommand(req, res) {
  const body = await readBody(req);
  if (body.method) {
    const response = await mcpHandle(body);
    return sendJson(res, 200, response);
  }
  const tool = String(body.tool || '').trim();
  if (!tool)
    return sendJson(res, 400, {
      error: 'tool requis',
      code: 'PIPELINE_MCP_TOOL_REQUIRED',
    });
  const args =
    body.arguments && typeof body.arguments === 'object'
      ? body.arguments
      : {};
  return sendJson(res, 200, await mcpCallTool(tool, args));
}

export function sources(req, res) {
  return sendJson(res, 200, listSources());
}

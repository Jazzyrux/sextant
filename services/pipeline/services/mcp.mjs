/* Couche 3 — cas d'usage du MCP pipeline. */

import { pipelineMcp } from '../mcp-runtime.mjs';

export function mcpOverview() {
  return {
    ok: true,
    server: pipelineMcp.serverInfo,
    tools: pipelineMcp.listTools(),
    resources: pipelineMcp.listResources(),
    sources: pipelineMcp.sources(),
  };
}

export function mcpHandle({ method, id, params }) {
  return pipelineMcp.handle({
    jsonrpc: '2.0',
    id: id ?? 1,
    method: String(method),
    params: params && typeof params === 'object' ? params : {},
  });
}

export async function mcpCallTool(tool, args) {
  const result = await pipelineMcp.callTool(tool, args);
  return { ok: result?.isError !== true, tool, result };
}

export function listSources() {
  return { ok: true, sources: pipelineMcp.sources() };
}

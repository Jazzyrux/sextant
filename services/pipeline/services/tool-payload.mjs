/* Couche 3 — appel d'un outil MCP et extraction de sa charge utile. */

import { pipelineMcp } from '../mcp-runtime.mjs';

export async function toolPayload(name, args = {}) {
  const result = await pipelineMcp.callTool(name, args);
  if (result?.isError)
    throw new Error(result.content?.[0]?.text || `Outil ${name} en erreur`);
  return result.structuredContent;
}

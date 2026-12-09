/* Couche 3 — assemblage MCP : clients et outils. Aucune entrée/sortie HTTP. */

import { createPipelineMcp } from './mcp.mjs';
import { askSextant, askStarNet } from './repositories/upstream.mjs';

export const pipelineMcp = createPipelineMcp({ askStarNet, askSextant });

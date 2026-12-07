/**
 * Every source Sextant knows, and the census that probes them.
 *
 * The catalogues stay where they live (registers, keyless sources, bulk files,
 * research candidates, CKAN discoveries, MCP servers, visual extraction,
 * enterprise connectors, macro, BIM Revit); this tool reads the one flattened
 * inventory over the app's own API. A source without an account, a key or a
 * bridge keeps its real status: reading the inventory never upgrades one, and
 * nothing is invented to fill a gap.
 */

import { defineTool } from '../catalog.js';

const ENTRY_FIELDS = [
  'id',
  'family',
  'label',
  'country',
  'status',
  'access',
  'licence',
  'endpoint',
  'provider',
  'provides',
  'requires',
  'sourceFile',
  'docs',
  'note',
  'health',
  'lastCheckedAt',
];

/** One inventory entry, without the fields a caller never acts on. */
export function inventoryEntry(entry) {
  const row = {};
  for (const field of ENTRY_FIELDS) {
    const value = entry?.[field];
    if (value === undefined) continue;
    row[field] = value;
  }
  return row;
}

export const sourcesInventory = defineTool({
  name: 'sources_inventory',
  title: 'Every source Sextant knows',
  description:
    'The unified source inventory: national registers, keyless sources, sources ' +
    'that need an account or a key, bulk files, research candidates, CKAN ' +
    'discoveries, MCP servers, visual extraction, enterprise systems, macro and ' +
    'the BIM Revit family, each with its real status, the file that owns it, its ' +
    'endpoint and its last probe. `family` and `status` filter, `limit` bounds ' +
    '(0 = everything). A needs-account or needs-config source stays as it is: it ' +
    'is never reported as connected.',
  inputSchema: {
    type: 'object',
    properties: {
      family: { type: 'string' },
      status: { type: 'string' },
      limit: { type: 'number' },
    },
    additionalProperties: false,
  },
  requires: ['sources'],
  async run(args, { services, signal }) {
    const payload = await services.sources.inventory({
      family: args.family,
      status: args.status,
      limit: args.limit,
      signal,
    });
    const families = Array.isArray(payload.families) ? payload.families : [];
    const counts = payload.counts || null;
    return {
      summary:
        `${payload.total} source(s)` +
        (args.family ? ` in ${args.family}` : '') +
        ` · ${counts?.actionable ?? 0} readable without an account · ` +
        `${counts?.gaps ?? 0} with a gap`,
      data: {
        schema: 'source-inventory/1',
        generatedAt: payload.generatedAt || null,
        families,
        counts,
        census: payload.census || null,
        total: payload.total,
        returned: payload.returned,
        truncated: payload.truncated === true,
        entries: (payload.entries || []).map(inventoryEntry),
      },
    };
  },
});

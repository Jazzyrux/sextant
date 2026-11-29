/**
 * Graphify, per company, for real.
 *
 * `server/intel/graph.js` already knows how to build a company's graph: its
 * sector, its city, its country, its director, its products, its platforms, the
 * peers that resemble it, and the dimensions nobody has filled yet. What it did
 * not do was **keep** the graph: it was rebuilt on every screen and forgotten.
 *
 * This module writes it down, one file per company, with its date. The point is
 * not storage for its own sake: a graph that is written can be reopened,
 * compared to the previous one and cited. A graph that is only computed cannot.
 *
 * What it refuses: fabricating a graph for a company the book does not hold
 * (`buildEntityGraph` throws, and the error is reported), and looping on the
 * same company — `nextUngraphed` only ever returns an id with no file yet.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEntityGraph } from '../intel/graph.js';

export const GRAPH_ROOT = () => process.env.GEV_GRAPH_DIR || '.gev/graphs';

/**
 * Company ids carry their register (`annuaire:10089264500019`), and a colon is
 * not a filename character on Windows: it silently writes an alternate data
 * stream on a file named after the first segment. The file name is sanitized;
 * the id stays intact inside the JSON, which is what gets read back.
 */
export function graphFile(id) {
  return String(id).replace(/[^A-Za-z0-9._-]/g, '_');
}

/** Every graph file written so far. */
export function listGraphs(root = GRAPH_ROOT()) {
  try {
    return readdirSync(root).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
}

export function readGraph(id, root = GRAPH_ROOT()) {
  try {
    return JSON.parse(readFileSync(join(root, `${graphFile(id)}.json`), 'utf8'));
  } catch {
    return null;
  }
}

export function saveGraph(graph, { id, root = GRAPH_ROOT(), now = Date.now() } = {}) {
  if (!id) throw new Error('un identifiant d’entreprise est requis');
  mkdirSync(root, { recursive: true });
  const file = join(root, `${graphFile(id)}.json`);
  writeFileSync(file, `${JSON.stringify({ ...graph, id, savedAt: now }, null, 2)}\n`, 'utf8');
  return file;
}

/** Build and persist one company's graph. The counts are read from the graph. */
export function graphifyCompany({
  store,
  intelStore,
  id,
  root = GRAPH_ROOT(),
  now = Date.now(),
} = {}) {
  if (!id) throw new Error('un identifiant d’entreprise est requis');
  const graph = buildEntityGraph({ store, intelStore, subject: { type: 'company', id } });
  const file = saveGraph(graph, { id, root, now });
  // `buildEntityGraph` returns `{ subjectKey, subject, graph: { nodes, edges } }`:
  // the nodes live one level down, and counting the wrong level reports a graph
  // with nothing in it.
  const nodes = graph?.graph?.nodes ?? graph?.nodes ?? [];
  const edges = graph?.graph?.edges ?? graph?.edges ?? [];
  return {
    id: String(id),
    file,
    nodes: Array.isArray(nodes) ? nodes.length : 0,
    edges: Array.isArray(edges) ? edges.length : 0,
    savedAt: now,
  };
}

/**
 * The first company of the book that has no graph yet.
 *
 * The scan is bounded (`limit`): a cartographer that walked 200 000 rows every
 * pass would be a database load, not a night-shift task.
 */
export function nextUngraphed(
  store,
  { root = GRAPH_ROOT(), page = 1000, maxPages = 2000 } = {}
) {
  const done = new Set(listGraphs(root).map((name) => name.replace(/\.json$/, '')));
  const isDone = (id) => done.has(graphFile(id));
  const size = Math.max(1, Math.min(Number(page) || 1000, 5000));
  // Walking the whole book, not its first `limit` rows: a fixed first page means
  // that once every company on it has a graph, the cartographer stops for good
  // even though thousands of companies have none. Paging is bounded by the book
  // itself; `maxPages` only guards against a query that ignores OFFSET.
  let offset = 0;
  let previousFirst = null;
  for (let visited = 0; visited < maxPages; visited += 1) {
    let rows = [];
    try {
      rows = store.query(
        'SELECT id FROM companies ORDER BY id LIMIT ? OFFSET ?',
        [size, offset],
      );
    } catch {
      return null;
    }
    if (!rows.length) return null;
    if (offset > 0 && String(rows[0]?.id) === previousFirst) return null;
    const row = rows.find((entry) => entry?.id && !isDone(entry.id));
    if (row) return String(row.id);
    previousFirst = String(rows[0]?.id);
    offset += rows.length;
    if (rows.length < size) return null;
  }
  return null;
}

/** One graph per pass, chosen so the same company is never redone. */
export function graphifyNext({ store, intelStore, root = GRAPH_ROOT() } = {}) {
  const id = nextUngraphed(store, { root });
  if (!id) return { id: null, reason: 'aucune entreprise du carnet sans graphe' };
  return graphifyCompany({ store, intelStore, id, root });
}

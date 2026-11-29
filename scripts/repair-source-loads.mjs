#!/usr/bin/env node
/**
 * Remettre les chargements de sources dans un état honnête.
 *
 * - Les 2 251 lignes `mcp` bloquées (401, timeout, 422, serveur sans outil
 *   data) n'ont produit aucune entreprise. Ce ne sont pas des sources : elles
 *   sont archivées dans `data_loads_archive`, et la découverte MCP reste
 *   suspendue par `GEV_MCP_DISCOVERY=0` tant qu'aucun jeton n'est fourni.
 *   Les 47 chargements MCP `done` et les 550 entreprises MCP sont conservés.
 * - Les tâches OSM désactivées après l'erreur Overpass 406 sont remises en
 *   attente. Le endpoint réparé est testé avant de lancer le runner.
 *
 *   node scripts/repair-source-loads.mjs          # dry-run
 *   node scripts/repair-source-loads.mjs --apply  # archive + réactive
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const { values } = parseArgs({
  options: {
    apply: { type: 'boolean', default: false },
    business: { type: 'string' },
    receipt: { type: 'string' },
  },
});

const businessPath = resolve(
  values.business || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const receiptPath = resolve(
  values.receipt || '.gev/source-repair.json',
);
if (!existsSync(businessPath)) {
  console.error(`Livre absent : ${businessPath}`);
  process.exit(1);
}

const db = new DatabaseSync(businessPath);
db.exec('PRAGMA busy_timeout = 30000');

const mcpBlocked = db
  .prepare(
    "SELECT COUNT(*) AS n FROM data_loads WHERE source = 'mcp' AND status IN ('blocked', 'running') AND COALESCE(extracted, 0) = 0",
  )
  .get().n;
const mcpDone = db
  .prepare("SELECT COUNT(*) AS n FROM data_loads WHERE source = 'mcp' AND status = 'done'")
  .get().n;
const osmDisabled = db
  .prepare("SELECT COUNT(*) AS n FROM harvest_tasks WHERE source = 'osm' AND status = 'disabled'")
  .get().n;
const osmPending = db
  .prepare("SELECT COUNT(*) AS n FROM harvest_tasks WHERE source = 'osm' AND status = 'pending'")
  .get().n;

const summary = {
  version: 1,
  applied: values.apply,
  generatedAt: new Date().toISOString(),
  businessPath,
  before: { mcpBlocked, mcpDone, osmDisabled, osmPending },
};

if (!values.apply) {
  console.log(JSON.stringify({ ...summary, note: 'dry-run' }, null, 2));
  process.exit(0);
}

db.exec('BEGIN IMMEDIATE');
try {
  db.exec(
    'CREATE TABLE IF NOT EXISTS data_loads_archive AS SELECT * FROM data_loads WHERE 0',
  );
  const archived = db
    .prepare(
      "INSERT INTO data_loads_archive SELECT * FROM data_loads WHERE source = 'mcp' AND status IN ('blocked', 'running') AND COALESCE(extracted, 0) = 0",
    )
    .run().changes;
  const removed = db
    .prepare(
      "DELETE FROM data_loads WHERE source = 'mcp' AND status IN ('blocked', 'running') AND COALESCE(extracted, 0) = 0",
    )
    .run().changes;
  const activated = db
    .prepare(
      "UPDATE harvest_tasks SET status = 'pending', next_run_at = 0, last_error = NULL WHERE source = 'osm' AND status = 'disabled'",
    )
    .run().changes;
  db.exec('COMMIT');
  summary.archived = Number(archived) || 0;
  summary.removed = Number(removed) || 0;
  summary.osmReactivated = Number(activated) || 0;
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}

summary.after = {
  mcpBlocked: db
    .prepare(
      "SELECT COUNT(*) AS n FROM data_loads WHERE source = 'mcp' AND status IN ('blocked', 'running') AND COALESCE(extracted, 0) = 0",
    )
    .get().n,
  mcpDone: db
    .prepare("SELECT COUNT(*) AS n FROM data_loads WHERE source = 'mcp' AND status = 'done'")
    .get().n,
  osmDisabled: db
    .prepare("SELECT COUNT(*) AS n FROM harvest_tasks WHERE source = 'osm' AND status = 'disabled'")
    .get().n,
  osmPending: db
    .prepare("SELECT COUNT(*) AS n FROM harvest_tasks WHERE source = 'osm' AND status = 'pending'")
    .get().n,
};
mkdirSync(dirname(receiptPath), { recursive: true });
writeFileSync(receiptPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
db.close();
console.log(JSON.stringify({ ...summary, receipt: receiptPath }, null, 2));

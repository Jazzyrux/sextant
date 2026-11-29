#!/usr/bin/env node
/**
 * Consolidate the book: reconcile the registers instead of stacking them.
 *
 * `merge.js` knows how to decide whether two rows are one company and how to
 * arbitrate their fields. What it lacked was a way to run on 31 million rows
 * without loading the whole book in memory, and a key that survives a register
 * boundary. This script supplies both:
 *
 *  - **identity pass** — streams the identifier columns only, and keeps just the
 *    keys that appear more than once. A register id is namespaced to its source,
 *    so it is dropped: what can join two registers is an LEI, a SIREN/SIRET, a
 *    VAT number, a website host or a phone line. No 60-million-row key table.
 *  - **name pass** — uses `companies_name_key (name_key, country)` to group the
 *    same normalised name inside one country, then lets the merge engine apply
 *    its own guards (same source never merges, a chain's shared domain does not
 *    collapse its branches, a name alone is not an identity).
 *
 * Everything is reversible: `store.consolidate` writes the absorbed row as an
 * alias before deleting it, and every run keeps a receipt in `.gev/merge/`.
 *
 *   node scripts/consolidate-business.mjs                      # plan, no write
 *   node scripts/consolidate-business.mjs --apply --mode identity
 *   node scripts/consolidate-business.mjs --apply --mode name --country FR
 *   node scripts/consolidate-business.mjs --apply --mode all --limit 500
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { openBusinessStore } from '../services/starnet/agents/store.js';
import {
  findMergeClusters,
  resolveGolden,
} from '../services/starnet/agents/merge.js';
import { identityKeys, nameKeyOf } from '../services/starnet/agents/identity.js';
import { normalizeName } from '../services/starnet/agents/dedupe.js';

const { values } = parseArgs({
  options: {
    db: { type: 'string' },
    apply: { type: 'boolean', default: false },
    mode: { type: 'string', default: 'all' },
    country: { type: 'string' },
    limit: { type: 'string' },
    'batch-size': { type: 'string', default: '20000' },
    'max-cluster': { type: 'string', default: '400' },
    state: { type: 'string', default: '.gev/consolidation-state.json' },
    report: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    [
      'Usage: node scripts/consolidate-business.mjs [--apply] [--mode identity|name|all]',
      '       [--country FR] [--limit n] [--batch-size n] [--max-cluster n]',
      '       [--db file] [--state file] [--report file]',
      '',
      'Sans --apply : plan seulement, aucune écriture.',
    ].join('\n'),
  );
  process.exit(0);
}

const dbPath = resolve(
  values.db || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const statePath = resolve(values.state);
const apply = Boolean(values.apply);
const mode = String(values.mode || 'all');
const onlyCountry = String(values.country || '').toUpperCase() || null;
const limit = Number(values.limit) || 0;
const batchSize = Math.max(1000, Number(values['batch-size']) || 20000);
const maxCluster = Math.max(2, Number(values['max-cluster']) || 400);

/** The keys that can cross a register boundary. `registration` cannot. */
const CROSS_SOURCE_KINDS = new Set([
  'lei',
  'siren',
  'siret',
  'cnpj',
  'abn',
  'vat',
  'domain',
  'phone',
]);

/** National numbers the engine can join across two registers. */
const NATIONAL_CROSS_KINDS = new Set(['siren', 'siret', 'cnpj', 'abn']);

const state = readJson(statePath, { identity: null, names: {}, runs: [] });
function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}
function saveState() {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2));
}

const reader = new DatabaseSync(dbPath, { readOnly: true });
reader.exec('PRAGMA busy_timeout = 120000');
const store = apply ? openBusinessStore({ file: dbPath }) : null;
const runId = new Date().toISOString().replace(/[:.]/g, '-');
// A merge deletes the absorbed rows. The alias table keeps only their ids, so a
// rollback needs the whole pre-merge rows: this JSONL is appended before each
// transaction and is durable even if the process is killed mid-run.
const backupPath = resolve('.gev/merge', `run-${runId}.backup.jsonl`);
if (apply) {
  mkdirSync(dirname(backupPath), { recursive: true });
  writeFileSync(backupPath, '');
}

const ROW_COLUMNS = `id, source, source_id, name, country, region, city, postal_code,
  address, lat, lon, website, phone, email, sector, subsector, industry, employees,
  revenue, revenue_currency, revenue_year, founded, description, siren, siret, vat,
  registration, registration_kind, legal_name, legal_form, naf, status, evidence,
  demo, completeness, confidence, field_sources`;

const toRow = (raw) => ({
  id: raw.id,
  source: raw.source,
  sourceId: raw.source_id,
  name: raw.name,
  country: raw.country,
  region: raw.region,
  city: raw.city,
  postalCode: raw.postal_code,
  address: raw.address,
  lat: raw.lat,
  lon: raw.lon,
  website: raw.website,
  phone: raw.phone,
  email: raw.email,
  sector: raw.sector,
  subsector: raw.subsector,
  industry: raw.industry,
  employees: raw.employees,
  revenue: raw.revenue,
  revenueCurrency: raw.revenue_currency,
  revenueYear: raw.revenue_year,
  founded: raw.founded,
  description: raw.description,
  siren: raw.siren,
  siret: raw.siret,
  vat: raw.vat,
  registration: raw.registration,
  registrationKind: raw.registration_kind,
  legalName: raw.legal_name,
  legalForm: raw.legal_form,
  naf: raw.naf,
  status: raw.status,
  demo: Boolean(raw.demo),
  completeness: raw.completeness,
  confidence: raw.confidence,
  evidence: parseEvidence(raw.evidence),
});

function parseEvidence(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function rowsByIds(ids) {
  const rows = [];
  for (let index = 0; index < ids.length; index += 400) {
    const chunk = ids.slice(index, index + 400);
    const placeholders = chunk.map(() => '?').join(',');
    for (const raw of reader
      // The whole row, not just the audit columns: rollback must restore every
      // field, including social links and enrichment state.
      .prepare(`SELECT * FROM companies WHERE id IN (${placeholders})`)
      .all(...chunk)) {
      const row = toRow(raw);
      // Keep the raw snapshot beside the mapped row without sending it through
      // the merge engine. It is written to the backup JSONL before deletion.
      row._raw = raw;
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Every decision, with the payload of the absorbed rows.
 *
 * The book keeps an alias (id, source, name) but not the address, the city or
 * the identifier of the row it absorbed. An audit of a merge needs exactly
 * those fields, so they are written here before the row disappears — and a
 * later `unmerge` has everything it needs to restore it.
 */
const plan = [];

const report = {
  mode,
  apply,
  country: onlyCountry,
  startedAt: new Date().toISOString(),
  scanned: 0,
  keysSeen: 0,
  collidingKeys: 0,
  clusters: 0,
  merged: 0,
  absorbed: 0,
  byKind: {
    lei: 0,
    siren: 0,
    siret: 0,
    cnpj: 0,
    abn: 0,
    vat: 0,
    domain: 0,
    phone: 0,
    name: 0,
  },
  rejected: 0,
  samples: [],
};

function pickIdentity(row) {
  return {
    id: row.id,
    source: row.source,
    sourceId: row.sourceId,
    name: row.name,
    country: row.country,
    city: row.city,
    postalCode: row.postalCode,
    address: row.address,
    siren: row.siren,
    siret: row.siret,
    vat: row.vat,
    registration: row.registration,
    website: row.website,
    phone: row.phone,
  };
}

function record(cluster, kind) {
  report.clusters += 1;
  report.byKind[kind] = (report.byKind[kind] || 0) + 1;
  const { golden, aliases } = resolveGolden(cluster.rows);
  report.absorbed += aliases.length;
  if (report.samples.length < 20)
    report.samples.push({
      kept: { id: golden.id, source: golden.source, name: golden.name, country: golden.country },
      absorbed: aliases.map((alias) => ({
        id: alias.id,
        source: alias.source,
        name: alias.name,
      })),
      reasons: cluster.reasons,
    });
  const aliasesToAbsorb = cluster.rows.filter((row) => row.id !== golden.id);
  plan.push({
    kind,
    golden: pickIdentity(golden),
    aliases: aliasesToAbsorb.map(pickIdentity),
    reasons: cluster.reasons,
  });
  if (store) {
    // One JSONL record per decision, written before the transaction. A killed
    // process leaves the rows recoverable even when the final plan file never
    // gets written.
    appendFileSync(
      backupPath,
      `${JSON.stringify({
        runId,
        kind,
        reasons: cluster.reasons,
        golden: golden._raw || null,
        aliases: aliasesToAbsorb.map((row) => row._raw || null),
        at: new Date().toISOString(),
      })}\n`,
    );
    store.consolidate({ golden, aliases });
    report.merged += 1;
  }
  return aliases.length;
}

/** Merge the clusters a candidate group produces, with all the engine's guards. */
function mergeGroup(rows, kind) {
  if (rows.length < 2) return 0;
  const clusters = findMergeClusters(rows, { bucketLimit: maxCluster });
  let absorbed = 0;
  for (const cluster of clusters) {
    if (limit && report.merged >= limit) break;
    absorbed += record(cluster, kind);
  }
  if (!clusters.length) report.rejected += 1;
  return absorbed;
}

async function identityPass() {
  console.error('[consolidate] identité : balayage des clés comparables…');
  const buckets = new Map();
  // Merging two rows of the same register is refused by the engine, so a
  // national number is only useful when another source could quote it. The
  // huge registers (SIRENE, ABN, …) carry millions of unique numbers each;
  // storing them would need a 10 GB Map to find a handful of cross-register
  // links. They are therefore skipped in the first pass and matched against
  // the keys the smaller sources published in a second pass over those rows
  // only.
  const bulk = new Set(
    reader
      .prepare(
        'SELECT source FROM companies GROUP BY source HAVING COUNT(*) > 1000000',
      )
      .all()
      .map((row) => row.source),
  );
  const isBulkNational = (row, kind) =>
    bulk.has(row.source) && NATIONAL_CROSS_KINDS.has(kind);
  // Only the identity columns: a full row is ~1 KB, and reading 31 million of
  // them turns a 36 GB scan into hours on a busy disk. The rows that actually
  // collide are fetched whole afterwards, by id.
  const stmt = reader.prepare(
    `SELECT rowid, id, source, source_id, name, country, city, postal_code,
            address, website, phone, siren, siret, vat, registration, evidence
     FROM companies WHERE rowid > ? ORDER BY rowid LIMIT ?`,
  );
  let after = Number(state.identity?.after || 0);
  let scanned = 0;
  for (;;) {
    const batch = stmt.all(after, batchSize);
    if (!batch.length) break;
    for (const raw of batch) {
      after = raw.rowid;
      scanned += 1;
      const row = toRow(raw);
      if (onlyCountry && String(row.country || '').toUpperCase() !== onlyCountry) continue;
      for (const { kind, key } of identityKeys(row)) {
        if (!CROSS_SOURCE_KINDS.has(kind)) continue;
        if (isBulkNational(row, kind)) continue;
        report.keysSeen += 1;
        const bucket = buckets.get(`${kind}|${key}`);
        if (!bucket) buckets.set(`${kind}|${key}`, { kind, key, ids: [row.id] });
        else if (bucket.ids.length < maxCluster) bucket.ids.push(row.id);
      }
    }
    // A dry run must not move the resume cursor: the next `--apply` has to
    // start from the beginning, not from a scan that wrote nothing.
    if (apply) state.identity = { after, scanned, at: Date.now() };
    if (scanned % (batchSize * 10) === 0) {
      if (apply) saveState();
      console.error(`[consolidate] ${scanned.toLocaleString('fr-FR')} lignes, ${buckets.size} clés`);
    }
    if (limit && report.merged >= limit) break;
  }

  // Second pass: the national identifiers of the huge registers, kept only
  // when a smaller source already published the same number. A key nobody
  // else quotes is dead weight and never enters the map.
  if (bulk.size) {
    console.error(
      `[consolidate] identité : rapprochement des grands registres (${[...bulk].join(', ')})…`,
    );
    const bulkList = [...bulk];
    const placeholders = bulkList.map(() => '?').join(',');
    const bulkStatement = reader.prepare(
      `SELECT rowid, id, source, source_id, name, country, city, postal_code,
              address, website, phone, siren, siret, vat, registration, evidence
       FROM companies WHERE rowid > ? AND source IN (${placeholders})
       ORDER BY rowid LIMIT ?`,
    );
    let afterBulk = 0;
    let scannedBulk = 0;
    for (;;) {
      const batch = bulkStatement.all(afterBulk, ...bulkList, batchSize);
      if (!batch.length) break;
      for (const raw of batch) {
        afterBulk = raw.rowid;
        scannedBulk += 1;
        const row = toRow(raw);
        if (onlyCountry && String(row.country || '').toUpperCase() !== onlyCountry) continue;
        for (const { kind, key } of identityKeys(row)) {
          if (!NATIONAL_CROSS_KINDS.has(kind)) continue;
          const bucket = buckets.get(`${kind}|${key}`);
          if (!bucket) continue;
          report.keysSeen += 1;
          if (bucket.ids.length < maxCluster) bucket.ids.push(row.id);
        }
      }
      if (scannedBulk % (batchSize * 10) === 0)
        console.error(
          `[consolidate] grands registres : ${scannedBulk.toLocaleString('fr-FR')} lignes`,
        );
    }
    report.scanned += scannedBulk;
    console.error(
      `[consolidate] grands registres : ${scannedBulk.toLocaleString('fr-FR')} lignes relues, ${report.keysSeen.toLocaleString('fr-FR')} clés retenues`,
    );
  }

  report.scanned += scanned;
  const colliding = [...buckets.values()].filter((bucket) => bucket.ids.length > 1);
  report.collidingKeys = colliding.length;
  console.error(
    `[consolidate] ${report.keysSeen.toLocaleString('fr-FR')} clés lues, ${colliding.length} en collision`,
  );
  let index = 0;
  for (const bucket of colliding) {
    index += 1;
    if (limit && report.merged >= limit) break;
    const rows = rowsByIds(bucket.ids);
    mergeGroup(rows, bucket.kind);
    if (index % 200 === 0)
      console.error(
        `[consolidate] ${index}/${colliding.length} clés · ${report.clusters} groupes · ${report.absorbed} absorbées`,
      );
  }
  if (apply) {
    state.identity = { after, scanned, doneAt: Date.now() };
    saveState();
  }
}

async function namePass() {
  const countries = onlyCountry
    ? [onlyCountry]
    : reader
        .prepare(
          `SELECT country, COUNT(*) AS n FROM companies
           WHERE country IS NOT NULL AND name_key IS NOT NULL
           GROUP BY country ORDER BY n DESC`,
        )
        .all()
        .map((row) => row.country);
  for (const country of countries) {
    if (limit && report.merged >= limit) break;
    if (state.names?.[country]?.doneAt) {
      console.error(`[consolidate] noms ${country} : déjà fait, ignoré`);
      continue;
    }
    console.error(`[consolidate] noms ${country} : recherche des homonymes…`);
    const groups = reader
      .prepare(
        `SELECT name_key, COUNT(*) AS n FROM companies
         WHERE country = ? AND name_key IS NOT NULL
         GROUP BY name_key HAVING n > 1 AND n <= ?
         ORDER BY n DESC`,
      )
      .all(country, maxCluster);
    console.error(`[consolidate] noms ${country} : ${groups.length} groupes candidats`);
    const fetch = reader.prepare(
      `SELECT ${ROW_COLUMNS} FROM companies WHERE country = ? AND name_key = ? LIMIT ?`,
    );
    let done = 0;
    for (const group of groups) {
      if (limit && report.merged >= limit) break;
      done += 1;
      const rows = fetch.all(country, group.name_key, maxCluster).map(toRow);
      mergeGroup(rows, 'name');
      if (done % 500 === 0)
        console.error(
          `[consolidate] noms ${country} ${done}/${groups.length} · ${report.absorbed} absorbées`,
        );
    }
    if (apply) {
      state.names = {
        ...(state.names || {}),
        [country]: { groups: groups.length, doneAt: Date.now() },
      };
      saveState();
    }
  }
}

try {
  const modes =
    mode === 'all' ? ['identity', 'name'] : [mode];
  for (const entry of modes) {
    if (entry === 'identity') await identityPass();
    if (entry === 'name') await namePass();
  }
} finally {
  reader.close();
  store?.close();
}

report.finishedAt = new Date().toISOString();
if (store) report.remaining = null;
report.backupPath = apply ? backupPath : null;
report.runId = runId;

const reportPath = resolve(
  values.report || `.gev/merge/run-${runId}.json`,
);
mkdirSync(dirname(reportPath), { recursive: true });
const planPath = reportPath.replace(/\.json$/, '.plan.json');
writeFileSync(planPath, JSON.stringify(plan, null, 2));
report.planPath = planPath;
report.planClusters = plan.length;
writeFileSync(reportPath, JSON.stringify(report, null, 2));
state.runs = [
  ...(state.runs || []).slice(-20),
  {
    at: report.startedAt,
    mode,
    apply,
    clusters: report.clusters,
    absorbed: report.absorbed,
    report: reportPath,
  },
];
saveState();
console.log(JSON.stringify({ ...report, reportPath }, null, 2));

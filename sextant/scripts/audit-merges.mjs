#!/usr/bin/env node
/**
 * Audit the merges the consolidation actually made.
 *
 * The book keeps an alias, but the absorbed row is gone; the plan file written
 * by `consolidate-business.mjs` keeps its name, city, postal code, address and
 * identifiers. This reads that file, draws a random sample, and re-checks every
 * decision with the same three questions a human would ask:
 *
 *   1. do the rows share an official identifier?
 *   2. otherwise, do their names overlap (one contains the other, or they share
 *      a significant token)?
 *   3. and does a place confirm it (same postal code, same city, or an address
 *      that describes the same street)?
 *
 * A cluster that answers none of them is a false positive and is reported as
 * such — the point of the audit is to be able to say "0 on 50", not "looks fine".
 *
 *   node scripts/audit-merges.mjs --plan .gev/merge/<run>.plan.json --sample 50
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { addressSimilarity } from '../services/starnet/agents/merge.js';
import { normalizeName } from '../services/starnet/agents/dedupe.js';
import { identityKeys } from '../services/starnet/agents/identity.js';

const { values } = parseArgs({
  options: {
    plan: { type: 'string' },
    sample: { type: 'string', default: '50' },
    out: { type: 'string' },
  },
});

function latestPlan() {
  if (values.plan) return resolve(values.plan);
  const directory = resolve('.gev/merge');
  if (!existsSync(directory)) return null;
  const plans = readdirSync(directory)
    .filter((name) => name.endsWith('.plan.json'))
    .map((name) => resolve(directory, name))
    .sort((left, right) => left.localeCompare(right));
  return plans.at(-1) || null;
}

const STOP = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'the', 'of', 'and', 'et', 'und', 'di',
  'sas', 'sarl', 'sa', 'gmbh', 'ltd', 'llc', 'inc', 'bv', 'nv', 'ab', 'oy',
  'as', 'aps', 'spa', 'srl', 'lda', 'sl', 'pte', 'pty', 'corp', 'co', 'ag',
]);

const tokens = (value) =>
  new Set(
    normalizeName(value)
      .split(' ')
      .filter((token) => token.length >= 3 && !STOP.has(token)),
  );

function namesOverlap(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const leftTokens = tokens(left);
  for (const token of tokens(right)) if (leftTokens.has(token)) return true;
  return false;
}

const AUDITED_KINDS = new Set(['lei', 'siren', 'siret', 'cnpj', 'abn', 'vat']);

/**
 * The identifier the merge engine actually joined on.
 *
 * SIRENE publishes its SIREN in `sourceId`, not in the `siren` column, and a
 * GLEIF row carries the same number in `registration`. Comparing only the four
 * columns would call that real join a false positive, so the derived keys of
 * both rows are compared too — the same function the consolidation used.
 */
function sharedDerivedIdentifier(left, right) {
  const keys = new Set(
    identityKeys(left)
      .filter((entry) => AUDITED_KINDS.has(entry.kind))
      .map((entry) => `${entry.kind}|${entry.key}`),
  );
  for (const entry of identityKeys(right))
    if (AUDITED_KINDS.has(entry.kind) && keys.has(`${entry.kind}|${entry.key}`))
      return entry.kind;
  return null;
}

function sameIdentifier(left, right) {
  for (const field of ['siren', 'siret', 'vat', 'registration']) {
    const a = String(left?.[field] || '').replace(/[^0-9A-Z]/gi, '').toUpperCase();
    const b = String(right?.[field] || '').replace(/[^0-9A-Z]/gi, '').toUpperCase();
    if (a && b && a === b) return field;
  }
  return sharedDerivedIdentifier(left, right);
}

function placeAgrees(left, right) {
  const postal = (row) => String(row?.postalCode || '').replace(/\s+/g, '');
  const city = (row) => normalizeName(row?.city);
  if (postal(left) && postal(left) === postal(right)) return 'postal';
  if (city(left) && city(left) === city(right)) return 'city';
  if (addressSimilarity(left?.address, right?.address) >= 0.6) return 'address';
  return null;
}

function auditCluster(cluster) {
  const golden = cluster.golden;
  const findings = [];
  let worst = null;
  for (const alias of cluster.aliases) {
    const identifier = sameIdentifier(golden, alias);
    const name = namesOverlap(golden.name, alias.name);
    const place = placeAgrees(golden, alias);
    const ok = Boolean(identifier) || (name && place);
    findings.push({
      alias: alias.id,
      name: alias.name,
      identifier,
      nameOverlap: name,
      place,
      ok,
    });
    if (!ok && !worst) worst = findings.at(-1);
  }
  return { ...cluster, findings, ok: !worst, failure: worst };
}

const planPath = latestPlan();
if (!planPath || !existsSync(planPath)) {
  console.error('Aucun plan de fusion trouvé. Lancez d’abord `--apply`.');
  process.exit(2);
}

const plan = JSON.parse(readFileSync(planPath, 'utf8'));
if (!plan.length) {
  console.error(`Le plan ${planPath} ne contient aucune fusion.`);
  process.exit(2);
}

const requested = Math.max(1, Number(values.sample) || 50);
// Deterministic sample: the same plan audited twice gives the same rows, which
// is what makes "0 on 50" a reproducible statement.
const step = Math.max(1, Math.floor(plan.length / requested));
const sample = [];
for (let index = 0; index < plan.length && sample.length < requested; index += step)
  sample.push(plan[index]);

const audited = sample.map(auditCluster);
const failures = audited.filter((entry) => !entry.ok);
const summary = {
  planPath,
  clustersInPlan: plan.length,
  sampled: audited.length,
  failures: failures.length,
  passed: audited.length - failures.length,
  byKind: audited.reduce((counts, entry) => {
    counts[entry.kind] = (counts[entry.kind] || 0) + 1;
    return counts;
  }, {}),
  auditedAt: new Date().toISOString(),
};

const out = resolve(
  values.out || planPath.replace(/\.plan\.json$/, '.audit.json'),
);
writeFileSync(out, JSON.stringify({ summary, failures, audited }, null, 2));

console.log(
  `${summary.passed}/${summary.sampled} fusions cohérentes, ${summary.failures} faux positif(s) sur ${plan.length} groupes`,
);
for (const entry of audited.slice(0, 50)) {
  const golden = entry.golden;
  const first = entry.findings[0];
  const verdict = entry.ok ? 'ok  ' : 'FAIL';
  console.log(
    `${verdict} ${entry.kind.padEnd(8)} ${String(golden.name).slice(0, 34).padEnd(34)} <= ${String(first?.name || '').slice(0, 30).padEnd(30)} ${first?.identifier || first?.place || (first?.nameOverlap ? 'nom' : '—')}`,
  );
}
console.log(`reçu : ${out}`);
process.exit(failures.length ? 1 : 0);

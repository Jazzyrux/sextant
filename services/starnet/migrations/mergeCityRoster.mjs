#!/usr/bin/env node
/**
 * Fusionne le roster complet de la cité dans le roster du harness.
 *
 * Le harness garde son propre `agent.roster.json` (profils complets) ; la cité
 * tient la liste des 3 534 agents dans `.starnet-workspace`. On ajoute seulement
 * les agents absents : aucun profil existant n'est remplacé, aucune fiche n'est
 * inventée. Le save reste l'autorité de l'emplacement et des stats.
 *
 *   node services/starnet/migrations/mergeCityRoster.mjs --source <roster> --target <roster> --apply
 */
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const valueOf = (name, fallback = null) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const APPLY = args.includes('--apply');
const SOURCE = resolve(valueOf('--source', '.starnet-workspace/agent.roster.json'));
const TARGET = resolve(valueOf('--target', '.starnet-workspace/agent.roster.json'));

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const source = read(SOURCE);
const target = read(TARGET);
const rows = (doc) => (Array.isArray(doc.agents) ? doc.agents : Array.isArray(doc.roster) ? doc.roster : []);
const sourceRows = rows(source);
const targetRows = rows(target);
const known = new Set(targetRows.map((row) => String(row?.agentId || row?.id || '')).filter(Boolean));
const missing = sourceRows.filter((row) => {
  const id = String(row?.agentId || row?.id || '');
  return id && !known.has(id);
});
const merged = targetRows.concat(missing);
const summary = {
  apply: APPLY,
  source: SOURCE,
  target: TARGET,
  sourceAgents: sourceRows.length,
  targetBefore: targetRows.length,
  added: missing.length,
  targetAfter: merged.length,
  addedSample: missing.slice(0, 8).map((row) => row.agentId || row.id),
};
if (!APPLY) {
  console.log(JSON.stringify(summary, null, 1));
  console.log('DRY — rien écrit. Ajoute --apply.');
  process.exit(0);
}
if (!missing.length) {
  console.log(JSON.stringify(summary, null, 1));
  console.log('Roster déjà complet.');
  process.exit(0);
}
const now = new Date().toISOString().replace(/[:.]/g, '-');
const backup = join(dirname(TARGET), 'migration-backups', `city-roster-${now}`);
mkdirSync(backup, { recursive: true });
copyFileSync(TARGET, join(backup, 'agent.roster.json'));
const output = { ...target, updatedAt: Date.now(), agents: merged };
const temp = `${TARGET}.${process.pid}.tmp`;
writeFileSync(temp, JSON.stringify(output), 'utf8');
renameSync(temp, TARGET);
console.log(JSON.stringify({ ...summary, backup }, null, 1));
console.log(`écrit : ${TARGET}`);

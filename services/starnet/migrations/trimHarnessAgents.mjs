#!/usr/bin/env node
/**
 * trimHarnessAgents.mjs — sépare le roster de la station physique.
 *
 * Le roster `.starnet-workspace/agent.roster.json` garde les 3 534 agents.
 * Le harness, lui, ne peut pas spawner 3 534 corps : son `doc.agents` doit
 * rester la liste des agents réellement installés. Ce script garde :
 *   - NOVA (`agent`), le héros ;
 *   - chaque agent qui possède un bureau dans `doc.station`.
 *
 * Les autres restent dans le roster et dans le donjon des cellules ; ils ne
 * sont pas supprimés. Le script refuse d'écrire si le harness écoute encore.
 *
 * Usage :
 *   node services/starnet/migrations/trimHarnessAgents.mjs --dry
 *   node services/starnet/migrations/trimHarnessAgents.mjs --apply
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace');
const SAVE = join(WORKSPACE, 'agent.save.json');
const ROSTER = join(WORKSPACE, 'agent.roster.json');
const RECEIPT = join(ROOT, '.gev', 'starnet', 'harness-agents.json');
const HARNESS = 'http://127.0.0.1:8787';

const apply = process.argv.includes('--apply');
const noBackup = process.argv.includes('--no-backup');

function idOf(agent) {
  return String(agent?.id || agent?.agentId || '');
}

async function harnessAlive() {
  try {
    const response = await fetch(`${HARNESS}/api/version`, {
      signal: AbortSignal.timeout(900),
      headers: { 'X-StarNet-Token': process.env.STARNET_API_TOKEN || 'sextant-dev-token' },
    });
    return response.ok;
  } catch {
    return false;
  }
}

function backup(label) {
  if (noBackup) return null;
  const dir = join(WORKSPACE, 'migration-backups', `harness-agents-${label}`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(SAVE, join(dir, 'agent.save.json'));
  if (existsSync(ROSTER)) copyFileSync(ROSTER, join(dir, 'agent.roster.json'));
  return dir;
}

async function main() {
  if (!existsSync(SAVE)) {
    console.error('agent.save.json est absent.');
    process.exit(1);
  }
  if (apply && (await harnessAlive())) {
    console.error('Le harness écoute encore sur 8787. Arrête-le avant --apply.');
    process.exit(1);
  }
  const save = JSON.parse(readFileSync(SAVE, 'utf8'));
  const doc = save.doc || save;
  const agents = Array.isArray(doc.agents) ? doc.agents : [];
  const station = doc.station || {};
  const desks = Array.isArray(station.props) ? station.props.filter((p) => p.t === 'desk' && p.agentId) : [];
  const deskIds = new Set(desks.map((p) => String(p.agentId)));
  const kept = agents.filter((agent) => {
    const id = idOf(agent);
    return id === 'agent' || deskIds.has(id);
  });
  const keptIds = new Set(kept.map(idOf));
  const missing = [...deskIds].filter((id) => !keptIds.has(id));
  const removed = agents.length - kept.length;
  const roster = existsSync(ROSTER) ? JSON.parse(readFileSync(ROSTER, 'utf8')) : null;
  const rosterIds = new Set((roster?.agents || []).map(idOf).filter(Boolean));

  console.log(
    JSON.stringify(
      {
        apply,
        agentsBefore: agents.length,
        agentsAfter: kept.length,
        removed,
        desks: desks.length,
        missingDeskAgents: missing.slice(0, 10),
        missingCount: missing.length,
        rosterAgents: rosterIds.size,
        rosterStillHasRemoved:
          removed === 0 ? null : kept.length + removed === rosterIds.size || rosterIds.size >= agents.length,
        note:
          'Le roster et le donjon gardent tous les agents. Seuls les agents installés (NOVA + un chef par cellule) sont chargés par le harness.',
      },
      null,
      2,
    ),
  );
  if (missing.length) {
    console.error(`Station refusée : ${missing.length} bureau(x) référence(nt) un agent absent de doc.agents.`);
    process.exit(1);
  }
  if (!apply) {
    console.log('DRY — rien écrit. Ajoute --apply pour modifier doc.agents.');
    return;
  }
  const dir = backup(new Date().toISOString().replace(/[:.]/g, '-'));
  if (dir) console.log(`sauvegarde : ${dir}`);
  doc.agents = kept;
  if (station.meta && station.meta.city) {
    station.meta.city.harnessAgents = kept.length;
    station.meta.city.rosterAgents = rosterIds.size;
    station.meta.city.harnessTrimmedAt = new Date().toISOString();
  }
  save.revision = Math.max(1, Number(save.revision) || 1) + 1;
  save.updatedAt = Date.now();
  save.savedAt = save.updatedAt;
  doc.updatedAt = save.updatedAt;
  doc._saveRevision = save.revision;
  doc._saveDirty = false;
  const tmp = `${SAVE}.tmp`;
  writeFileSync(tmp, JSON.stringify(save), 'utf8');
  renameSync(tmp, SAVE);
  const receipt = {
    version: 1,
    appliedAt: new Date().toISOString(),
    backup: dir,
    agentsBefore: agents.length,
    agentsAfter: kept.length,
    removed,
    desks: desks.length,
    rosterAgents: rosterIds.size,
    note:
      'doc.agents ne contient plus que NOVA et les agents installés. agent.roster.json est intact : les 3 534 agents restent dans le donjon.',
  };
  // The harness rewrites the roster from its own doc.agents on every save. Keep
  // the 3 534-agent roster read-only so one harness save cannot shrink the city.
  let rosterReadOnly = false;
  try {
    if (process.platform === 'win32') execFileSync('attrib', ['+R', ROSTER], { stdio: 'ignore' });
    else chmodSync(ROSTER, 0o444);
    rosterReadOnly = true;
  } catch (error) {
    console.warn(`roster non protégé en lecture seule : ${error.message}`);
  }
  receipt.rosterReadOnly = rosterReadOnly;
  mkdirSync(join(ROOT, '.gev', 'starnet'), { recursive: true });
  writeFileSync(RECEIPT, JSON.stringify(receipt, null, 2), 'utf8');
  console.log(`écrit : ${SAVE}`);
  console.log(`roster en lecture seule : ${rosterReadOnly}`);
  console.log(`reçu : ${RECEIPT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

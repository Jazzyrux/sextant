#!/usr/bin/env node
/**
 * Reconstruit la Cité des Pays, pays par pays et étage par étage.
 *
 * - supprime TOUS les agents `faction-*` (chefs, rôles, unités, équipes) ;
 * - recrée exactement 10 agents par pays : le chef + les 9 rôles canoniques ;
 * - remet chaque agent sur l'étage de son pays (les postes existants sont conservés) ;
 * - supprime les postes des 6 agents d'intégration excédentaires ;
 * - modèle Kimi pour les chefs / orchestrateurs, modèle basique pour les rôles ;
 * - recale les compteurs de la Cité.
 *
 * Dry-run par défaut. `--write` applique, après sauvegarde dans backups/.
 * Le sidecar doit être arrêté avant `--write`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASIC = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const SMART = 'moonshotai/kimi-k3.1-pro';
const ROLES = [
  'veille',
  'recensement',
  'collecte',
  'enrichissement',
  'juridictions',
  'connecteurs',
  'sources',
  'macro',
  'controle',
];

const argv = new Set(process.argv.slice(2));
const WRITE = argv.has('--write');
const dirArg = process.argv.find((a) => a.startsWith('--dir='));
const root =
  (dirArg && dirArg.slice('--dir='.length)) ||
  process.env.STARNET_WORKSPACE ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'StarNet', 'workspaces');

const savePath = path.join(root, 'agent.save.json');
const rosterPath = path.join(root, 'agent.roster.json');
const cronPath = path.join(root, 'cron.jobs.json');

const now = Date.now();
const iso = new Date(now).toISOString();
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));

if (!fs.existsSync(savePath)) throw new Error(`save introuvable: ${savePath}`);
if (!fs.existsSync(rosterPath)) throw new Error(`roster introuvable: ${rosterPath}`);

const save = readJson(savePath);
const roster = readJson(rosterPath);
const doc = save.doc;
const st = doc && doc.station;
if (!st || !st.meta || !Array.isArray(st.meta.levelNames)) {
  throw new Error('station/meta.levelNames absent');
}
if (!Array.isArray(doc.agents) || !Array.isArray(roster.agents)) {
  throw new Error('agents absents');
}

const isFactionId = (id) => /^faction-[a-z]{2}(?:-|$)/.test(String(id || ''));
const countryOf = (id) => String(id).slice('faction-'.length, 'faction-'.length + 2);
const idOf = (code) => `faction-${code}`;
const roleIdOf = (code, role) => `faction-${code}-role-${role}`;

/* ---------- 1. les 220 pays et leur étage ---------- */
const floors = new Map();
for (const id of st.order) {
  const room = st.rooms[id];
  const match = /^([A-Z]{2}) · COULOIR$/.exec(String(room && room.name));
  if (!match) continue;
  const level = Number.isFinite(Number(room.level)) ? Number(room.level) : 0;
  const label = st.meta.levelNames[level] || '';
  if (!/^PAYS · /.test(label)) continue;
  const code = match[1].toLowerCase();
  if (floors.has(code)) throw new Error(`pays en double: ${code}`);
  floors.set(code, { code, level, label });
}
const ordered = [...floors.values()].sort((a, b) => a.level - b.level);
if (ordered.length !== 220) {
  throw new Error(`220 pays attendus, ${ordered.length} trouvés dans les étages`);
}

/* ---------- 2. l'ancien personnel pays ---------- */
const oldAgents = doc.agents.filter((a) => isFactionId(a.id));
const byId = new Map(oldAgents.map((a) => [a.id, a]));
const oldRoster = new Map(roster.agents.filter((r) => isFactionId(r.agentId)).map((r) => [r.agentId, r]));
const oldIds = new Set(oldAgents.map((a) => a.id));

const problems = [];
for (const { code, level, label } of ordered) {
  for (const role of ['', ...ROLES]) {
    const id = role ? roleIdOf(code, role) : idOf(code);
    if (!byId.has(id)) problems.push(`${label}: agent manquant ${id}`);
    if (!oldRoster.has(id)) problems.push(`${label}: roster manquant ${id}`);
  }
}
if (problems.length) {
  console.error(problems.slice(0, 40).join('\n'));
  throw new Error(`${problems.length} incohérence(s) avant reconstruction`);
}

/* ---------- 3. reconstruire les 2 200 agents ---------- */
const fixCounts = (value) => {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\b15 agents\b/gi, '9 agents')
    .replace(/\b16 agents\b/gi, '10 agents')
    .replace(/le poste de commandement, les neuf rôles, l’unité d’acquisition et l’équipe d’intégration/gi, 'le poste de commandement et les neuf rôles')
    .replace(/\bet l’équipe d’intégration\b/gi, '')
    .replace(/\bet l'unité d’acquisition\b/gi, '');
};
const fixAgent = (old, model) => {
  const next = clone(old);
  next.model = model;
  next.provider = 'custom';
  next.createdAt = now;
  next.purpose = fixCounts(next.purpose);
  if (next.docs && typeof next.docs === 'object') {
    for (const key of Object.keys(next.docs)) next.docs[key] = fixCounts(next.docs[key]);
  }
  return next;
};
const fixRoster = (old, agent, model) => {
  if (!old) throw new Error(`roster introuvable pour ${agent.id}`);
  return {
    ...clone(old),
    agentId: agent.id,
    name: agent.name,
    model,
    provider: 'custom',
    role: fixCounts(old.role),
    system: fixCounts(old.system),
  };
};

const rebuilt = [];
const rebuiltRoster = [];
for (const { code, level, label } of ordered) {
  const leadOld = byId.get(idOf(code));
  const lead = fixAgent(leadOld, SMART);
  lead.role = 'orchestrator';
  const leadRoster = fixRoster(oldRoster.get(idOf(code)), lead, SMART);
  rebuilt.push(lead);
  rebuiltRoster.push(leadRoster);

  for (const role of ROLES) {
    const id = roleIdOf(code, role);
    const agent = fixAgent(byId.get(id), BASIC);
    agent.role = 'specialist';
    rebuilt.push(agent);
    rebuiltRoster.push(fixRoster(oldRoster.get(id), agent, BASIC));
  }

  const props = st.props.filter((p) => p.agentId && (p.agentId === idOf(code) || p.agentId.startsWith(`${idOf(code)}-role-`)));
  const levels = new Set(props.map((p) => Number(p.level) || 0));
  if (levels.size !== 1 || !levels.has(level)) {
    problems.push(`${label}: postes sur les niveaux ${[...levels].join(',')} au lieu de ${level}`);
  }
  for (const agent of rebuilt.slice(-10)) {
    if (!props.some((p) => p.agentId === agent.id)) problems.push(`${label}: aucun poste pour ${agent.id}`);
  }
}
if (problems.length) {
  console.error(problems.slice(0, 40).join('\n'));
  throw new Error(`${problems.length} problème(s) de placement; rien n'a été écrit`);
}

/* ---------- 4. agents hors-pays : Kimi aux orchestrateurs, basique aux autres ---------- */
const specials = doc.agents.filter((a) => !isFactionId(a.id));
const smartSpecial = (a) =>
  a.id === 'agent' ||
  a.role === 'orchestrator' ||
  /^integration-(eu|forge|global)-team$/.test(a.id);
for (const a of specials) {
  a.model = smartSpecial(a) ? SMART : BASIC;
  a.provider = 'custom';
}

const finalAgents = [...specials, ...rebuilt];
const finalIds = new Set(finalAgents.map((a) => a.id));
const removedIds = [...oldIds].filter((id) => !finalIds.has(id));

/* ---------- 5. NOVA : les compteurs de son prompt suivent la Cité ---------- */
const total = finalAgents.length;
for (const a of specials) {
  if (a.id !== 'agent') continue;
  const rewrite = (value) =>
    typeof value === 'string'
      ? value.replace(/\b2[  ]?204\b/g, '2 200').replace(/\b3[  ]?534\b/g, String(total)).replace(/\b3534\b/g, String(total))
      : value;
  a.purpose = rewrite(a.purpose);
  if (a.docs && typeof a.docs === 'object') {
    for (const key of Object.keys(a.docs)) a.docs[key] = rewrite(a.docs[key]);
  }
}

/* ---------- 6. roster : mêmes agents, mêmes prompts, modèles alignés ---------- */
const specialRoster = roster.agents.filter((r) => !isFactionId(r.agentId));
const agentById = new Map(finalAgents.map((a) => [a.id, a]));
for (const r of specialRoster) {
  const a = agentById.get(r.agentId);
  if (a) {
    r.model = a.model;
    r.provider = 'custom';
    if (a.id === 'agent' && typeof r.system === 'string') {
      r.system = r.system.replace(/\b2[  ]?204\b/g, '2 200').replace(/\b3[  ]?534\b/g, String(total)).replace(/\b3534\b/g, String(total));
    }
  }
}
const finalRoster = [...specialRoster, ...rebuiltRoster];

/* ---------- 7. postes : retirer ceux des agents supprimés ---------- */
const removed = new Set(removedIds);
const beforeProps = st.props.length;
st.props = st.props.filter((p) => !p.agentId || !removed.has(p.agentId));
const removedProps = beforeProps - st.props.length;

/* ---------- 8. compteurs de la Cité ---------- */
const city = st.meta.city || (st.meta.city = {});
city.agentsPerCell = 10;
city.agentsPerFloor = 10;
city.harnessAgents = finalAgents.length;
city.rosterAgents = finalRoster.length;
city.orchestrators = finalAgents.filter((a) => a.role === 'orchestrator').length;
city.rebuiltAt = iso;
city.rebuiltFrom = 'reseedCountryCity.mjs';
if (doc.stationStats && typeof doc.stationStats === 'object') {
  if ('agents' in doc.stationStats) doc.stationStats.agents = finalAgents.length;
  if ('rosterAgents' in doc.stationStats) doc.stationStats.rosterAgents = finalRoster.length;
}

/* ---------- 9. écriture atomique + sauvegarde ---------- */
const counts = {
  countries: ordered.length,
  countryAgents: rebuilt.length,
  removedCountryAgents: oldIds.size - rebuilt.length,
  specialAgents: specials.length,
  total,
  smart: finalAgents.filter((a) => a.model === SMART).length,
  basic: finalAgents.filter((a) => a.model === BASIC).length,
  removedProps,
};
console.log(JSON.stringify({ root, write: WRITE, counts, first: ordered.slice(0, 3), last: ordered.slice(-3) }, null, 2));

if (!WRITE) {
  console.log('\nDRY-RUN: rien écrit. Relancer avec --write, sidecar arrêté.');
  process.exit(0);
}

const backupDir = path.join(root, 'backups', `reseed-${iso.replace(/[:.]/g, '-')}`);
fs.mkdirSync(backupDir, { recursive: true });
for (const file of [savePath, rosterPath, cronPath]) {
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(backupDir, path.basename(file)));
}
console.log(`sauvegarde: ${backupDir}`);

const revision = Number(save.revision || 0) + 1;
save.revision = revision;
save.updatedAt = now;
save.savedAt = now;
save.doc.updatedAt = iso;
save.doc._saveRevision = revision;
save.doc._saveDirty = false;
save.doc.agents = finalAgents;
roster.agents = finalRoster;
roster.updatedAt = now;
roster.saveRevision = revision;

const writeAtomic = (file, value) => {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
};
writeAtomic(savePath, save);
writeAtomic(rosterPath, roster);
console.log(`écrit: ${finalAgents.length} agents, ${finalRoster.length} roster, révision ${revision}`);

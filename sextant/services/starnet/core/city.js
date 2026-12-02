/**
 * La cité des cellules StarNet.
 *
 * Le roster contient 3 534 agents et 224 cellules, mais aucune surface ne les
 * montrait ensemble : l’ancienne page 4180 affichait six « salles » de service et le
 * harness une seule pièce HOME. Ce module lit les mêmes fichiers que `crew.js`
 * et construit la carte spatiale réelle : une cellule par bureau de chef, ses
 * rôles, son unité, son équipe d'intégration, sa salle de concertation, son
 * annexe JARVIS et son Ultron.
 *
 * Aucune valeur n'est inventée :
 *   - les agents, leurs niveaux et leurs XP viennent de `agent.save.json` ;
 *   - les runs viennent de `runs.jsonl` ;
 *   - les livrables viennent de `.gev/starnet/city-runs/index.json` (un
 *     livrable = un fichier écrit par un run réel, avec son runId) ;
 *   - l'état des rôles vient de `.gev/agents/factions.json`, des équipes
 *     d'intégration et du quart de nuit ;
 *   - une mesure absente reste `null`, jamais `0`.
 *
 * Le « niveau de cellule » est un compteur de chantier explicite : 1 +
 * nombre de livrables mesurés, plafonné à 20. Il ne remplace pas le niveau
 * d'agent, qui ne monte que sur une approbation explicite du propriétaire
 * (la route `/api/starnet/city/rate` transmet cette approbation au harness).
 *
 * La tour a 8 étages de 28 cellules, chacun avec un ascenseur et une facilité.
 * Le harness reste un plateau 2D : les étages sont la vue du donjon, pas 224
 * corps empilés dans une station qui ne sait pas dessiner deux niveaux.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const CITY_VERSION = 3;
export const CITY_FLOORS = 8;
export const CITY_CELLS_PER_FLOOR = 28;
export const CITY_COLUMNS = 14;
export const CITY_ROWS = 2;
export const CITY_CELL_W = 12;
export const CITY_CELL_H = 8;
export const CITY_FORUMS = 14;
export const CITY_GAP = 3;
export const CITY_BLOCK_COLS = 4;
export const CITY_BLOCK_ROWS = 4;
export const CITY_FLOOR_W = 192;
export const CITY_FLOOR_H = 33;
export const CITY_WORLD_W = CITY_FLOOR_W;
export const CITY_WORLD_H = CITY_FLOOR_H;
export const CITY_CORRIDOR_Y = 19;
export const CITY_FACILITY_Y = 23;
export const CITY_FACILITY_H = 7;
export const CITY_ELEVATOR_X = 180;
export const CITY_AMENITY_W = 48;
export const CITY_MAX_DELIVERABLES = 20;
const LEVEL_K = 25; // même courbe que starnet-harness/frontend/app/xp.js

const CACHE_MS = 4000;

function levelForXp(xp) {
  const value = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * value) / LEVEL_K)) / 2));
}
let cache = null;

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function readJsonl(path) {
  if (!existsSync(path)) return [];
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function iso(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(number)) return null;
  const date = new Date(number < 1e12 ? number * 1000 : number);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value, max = 240) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

function count(value) {
  if (!value) return 0;
  return Array.isArray(value) ? value.length : Object.keys(value).length;
}

function cellIdOf(agentId) {
  const id = String(agentId || '');
  if (id === 'agent') return 'nova';
  if (id.startsWith('faction-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('integration-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('night-')) return 'nuit';
  return id ? 'autres' : '';
}

function kindOf(agentId) {
  const id = String(agentId || '');
  if (id === 'agent') return 'hero';
  if (/^faction-[a-z0-9]{1,8}$/.test(id)) return 'lead';
  if (id.startsWith('night-')) return 'night';
  if (id.includes('-role-')) return 'role';
  if (id.endsWith('-unit')) return 'unit';
  if (id.includes('-team-')) return 'teamRole';
  if (id.endsWith('-team')) return 'team';
  if (id.startsWith('integration-')) return 'team';
  return 'other';
}

function roleOf(agentId) {
  const id = String(agentId || '');
  if (id.includes('-role-')) return id.split('-role-').pop();
  if (id.includes('-team-')) return id.split('-team-').pop();
  if (id.endsWith('-unit')) return 'unite';
  if (id.startsWith('night-')) return id.slice(6);
  return null;
}

function codeOf(cellId) {
  if (cellId === 'nuit') return 'NUIT';
  if (cellId.startsWith('faction-') || cellId.startsWith('integration-')) {
    return cellId.split('-')[1].toUpperCase();
  }
  return cellId.toUpperCase();
}

function isCountryCell(cellId) {
  return cellId.startsWith('faction-');
}

function isIntegrationCell(cellId) {
  return cellId.startsWith('integration-') && cellId !== 'integration-forge';
}

function hash(value) {
  let result = 2166136261;
  for (const char of String(value)) {
    result ^= char.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

const FLOOR_THEMES = [
  { name: 'ACCUEIL', theme: 'ML / MCP' },
  { name: 'ENTRAÎNEMENT', theme: 'CENTRE D’ENTRAÎNEMENT' },
  { name: 'QUARTIERS', theme: 'REPOS' },
  { name: 'ARCHIVES', theme: 'MÉMOIRE' },
  { name: 'INFIRMERIE', theme: 'SITUATIONS' },
  { name: 'FORGE', theme: 'FABRICATION' },
  { name: 'OBSERVATOIRE', theme: 'MESURES' },
  { name: 'TOIT', theme: 'PLAZA' },
];

function cellStatus(faction) {
  const roles = Object.values(faction?.roles || {});
  const busy = roles.some((role) => role?.busy === true);
  const failed = roles.filter(
    (role) =>
      role?.status === 'blocked' ||
      role?.status === 'error' ||
      role?.status === 'retrying' ||
      role?.lastError,
  ).length;
  const ok = roles.filter((role) => role?.status === 'ok').length;
  if (busy) return 'working';
  if (failed) return 'situation';
  if (roles.length > 0 && ok === roles.length) return 'done';
  if (roles.length === 0) return 'never';
  return 'idle';
}

function statusLabel(status) {
  return {
    working: 'en mission',
    situation: 'porte scellée',
    done: 'cellule complète',
    idle: 'en veille',
    never: 'jamais réveillée',
    ready: 'prête',
  }[status] || status || 'inconnu';
}

function agentRow(rosterRow, savedRow, context) {
  const saved = savedRow || {};
  const stats = saved.stats || {};
  const counters = stats.counters || {};
  const id = String(rosterRow?.agentId || saved.id || '');
  const role = roleOf(id);
  const roleState = role && context.faction?.roles ? context.faction.roles[role] : null;
  const teamRole =
    role && context.team?.roles?.includes?.(role) ? context.team.roles.indexOf(role) : -1;
  const kind = kindOf(id);
  const runRows = context.runsByAgent.get(id) || [];
  const lastRun = runRows.length ? runRows[runRows.length - 1] : null;
  const deliverables = (context.deliverablesByAgent.get(id) || []).length;
  const isLead = kind === 'lead' || (kind === 'team' && id.endsWith('-team'));
  // Le registre de croissance (growth-ratings.jsonl) est la source de vérité du
  // harness. Le save peut accuser un retard d'un chargement : on prend le plus
  // haut des deux, jamais une valeur estimée.
  const xpSaved = finite(stats.xp) || 0;
  const ledgerXp = context.ledgerXpByAgent.get(id) || 0;
  const xpApproved = Math.max(xpSaved, ledgerXp);
  const levelCalculated = levelForXp(xpApproved);
  const levelSaved = finite(stats.level);
  const level = Math.max(levelSaved || 0, levelCalculated);
  const status = isLead
    ? context.cellStatus
    : roleState?.status ||
      (teamRole >= 0 ? context.team?.status : null) ||
      (kind === 'unit' ? context.team?.status : null) ||
      'idle';
  return {
    id,
    name: text(rosterRow?.name || saved.name, 80) || id,
    kind,
    role,
    status: text(status, 24) || 'idle',
    busy: roleState?.busy === true,
    mission: text(saved.purpose, 220) || text(rosterRow?.role, 220) || null,
    attempts: finite(roleState?.attempts),
    failures: finite(roleState?.failures),
    lastResult: text(roleState?.lastResult, 220),
    lastError: text(roleState?.lastError, 220),
    lastRunAt: iso(roleState?.lastRunAt || lastRun?.startedAt || null),
    nextAttemptAt: iso(roleState?.nextAttemptAt),
    xp: xpSaved,
    level,
    lifetimeXp: finite(stats.lifetimeXp),
    confidence: finite(stats.confidence),
    tasksDone: finite(counters.tasksDone),
    runs: runRows.length || finite(counters.runs),
    runsWon: finite(counters.runsWon),
    deliverables,
    xpLedger: ledgerXp,
    xpApproved,
    levelSaved,
    levelCalculated,
    placement: null,
  };
}

/**
 * Où chaque agent doit être : la salle de son rôle, le poste de commandement
 * pour l'orchestrateur, l'unité pour l'unité d'acquisition, l'intégration pour
 * l'équipe et le quart de nuit pour le veilleur. Aucune salle n'est inventée :
 * ces noms existent dans le plan de la cité.
 */
function placementOf(agent, cellId) {
  if (!agent) return null;
  if (agent.kind === 'lead') {
    return { roomId: `${cellId}-office`, room: 'Poste de commandement · orchestrateur' };
  }
  if (agent.kind === 'role') {
    return {
      roomId: `${agent.id}-room`,
      room: ROLE_LABELS[agent.role] || agent.name || 'Rôle',
    };
  }
  if (agent.kind === 'unit') {
    return { roomId: `${cellId}-unit`, room: 'Unité d’acquisition' };
  }
  if (agent.kind === 'team' || agent.kind === 'teamRole') {
    return { roomId: `${cellId}-team`, room: 'Salle d’intégration' };
  }
  if (agent.kind === 'night') {
    return { roomId: `${cellId}-night`, room: 'Quart de nuit' };
  }
  return { roomId: `${cellId}-office`, room: 'Poste de commandement' };
}

function roomFor(agent, label, kind = 'role') {
  return {
    id: `${agent.id}-room`,
    label,
    kind,
    agentId: agent.id,
    status: agent.status,
    busy: agent.busy,
    lastResult: agent.lastResult,
    lastError: agent.lastError,
    lastRunAt: agent.lastRunAt,
    level: agent.level,
  };
}

function readDeliverables(root) {
  const manifest = readJson(join(root, '.gev', 'starnet', 'city-runs', 'index.json'));
  const rows = Array.isArray(manifest?.deliverables) ? manifest.deliverables : [];
  return rows
    .filter((row) => row && row.agentId)
    .map((row) => ({
      id: text(row.id, 120) || `${row.agentId}-${row.runId || row.at || ''}`,
      agentId: String(row.agentId),
      cell: text(row.cell, 40) || cellIdOf(row.agentId),
      name: text(row.name, 120),
      runId: text(row.runId, 120),
      file: text(row.file, 300),
      at: iso(row.at),
      reason: text(row.reason, 40),
      outcome: text(row.outcome, 60),
      chars: finite(row.chars),
      prompt: text(row.prompt, 600),
    }))
    .sort((left, right) => String(left.at).localeCompare(String(right.at)));
}

function buildAgentsByCell(rosterRows, savedById) {
  const byCell = new Map();
  for (const row of rosterRows) {
    const id = String(row?.agentId || '');
    if (!id) continue;
    const cell = cellIdOf(id);
    if (!cell || cell === 'nova') continue;
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push(row);
  }
  return byCell;
}

function cellName(cellId, faction, team) {
  if (cellId === 'nuit') return 'Quart de nuit';
  if (cellId === 'integration-forge') return 'FORGE';
  if (team?.name) return team.name;
  if (faction?.name) return faction.name;
  return codeOf(cellId);
}

function buildCell({
  cellId,
  rows,
  savedById,
  faction,
  team,
  unit,
  runsByAgent,
  deliverablesByAgent,
  ratingsByRun,
  ledgerXpByAgent,
  skillsCount,
  threads,
  root,
}) {
  const code = codeOf(cellId);
  const kind = isCountryCell(cellId)
    ? 'country'
    : cellId === 'nuit'
      ? 'night'
      : 'integration';
  const computedStatus = cellStatus(faction);
  const roles = Object.values(faction?.roles || {});
  const rolesOk = roles.filter((role) => role?.status === 'ok').length;
  const rolesTotal = roles.length;
  const teamStatus = team?.status || (kind === 'night' ? 'working' : 'idle');
  const context = {
    faction,
    team,
    unit,
    runsByAgent,
    deliverablesByAgent,
    ratingsByRun,
    ledgerXpByAgent,
    skillsCount,
    cellStatus: computedStatus === 'never' ? teamStatus : computedStatus,
  };
  const agents = rows
    .map((row) => agentRow(row, savedById.get(String(row.agentId)), context))
    .sort((left, right) => {
      const rank = { lead: 0, team: 1, role: 2, teamRole: 3, unit: 4, night: 5, other: 6 };
      return (rank[left.kind] ?? 9) - (rank[right.kind] ?? 9) ||
        left.name.localeCompare(right.name, 'fr');
    });
  for (const agent of agents) agent.placement = placementOf(agent, cellId);
  const chief =
    agents.find((agent) => agent.kind === 'lead') ||
    agents.find((agent) => agent.kind === 'team') ||
    agents[0] ||
    null;
  const roleAgents = agents.filter((agent) => agent.kind === 'role');
  const teamAgents = agents.filter(
    (agent) => agent.kind === 'teamRole' || agent.kind === 'team',
  );
  const unitAgent = agents.find((agent) => agent.kind === 'unit');
  const nightAgents = agents.filter((agent) => agent.kind === 'night');
  const deliverables = agents.flatMap(
    (agent) => deliverablesByAgent.get(agent.id) || [],
  );
  const runs = rows.flatMap((row) => runsByAgent.get(String(row.agentId)) || []);
  const runsDone = runs.filter(
    (run) => run.outcome === 'succeeded' || run.reason === 'done',
  ).length;
  const runsFailed = runs.filter(
    (run) => run.outcome === 'failed' || run.reason === 'error',
  ).length;
  const lastRunAt =
    runs
      .map((run) => Number(run.startedAt) || 0)
      .filter(Boolean)
      .sort((left, right) => right - left)[0] || null;
  const tasksDone = agents.reduce(
    (total, agent) => total + (Number(agent.tasksDone) || 0),
    0,
  );
  const xpApproved = agents.reduce(
    (total, agent) => total + (Number(agent.xpApproved) || 0),
    0,
  );
  const ratings = deliverables.filter((deliverable) =>
    ratingsByRun.has(deliverable.runId),
  ).length;
  const levels = agents
    .map((agent) => Number(agent.level))
    .filter((level) => Number.isFinite(level) && level > 0);
  const maxLevel = levels.length ? Math.max(...levels) : null;
  const avgLevel = levels.length
    ? Math.round((levels.reduce((total, level) => total + level, 0) / levels.length) * 10) / 10
    : null;
  const jarvis = faction?.jarvis || null;
  const helpers = Array.isArray(jarvis?.helpers) ? jarvis.helpers : [];
  const helperActive = helpers.filter(
    (helper) => helper?.status === 'running' || helper?.status === 'queued',
  ).length;
  const helperDone = helpers.filter((helper) => helper?.status === 'done').length;
  const helperFailed = helpers.filter((helper) => helper?.status === 'failed').length;
  const workLevel = Math.min(
    CITY_MAX_DELIVERABLES,
    1 + deliverables.length,
  );
  const orchestrator = chief
    ? {
        id: chief.id,
        name: chief.name,
        label: 'Orchestrateur d’étage',
        kind: 'orchestrator',
        status: chief.status,
        busy: chief.busy,
        lastResult: chief.lastResult,
        lastError: chief.lastError,
        lastRunAt: chief.lastRunAt,
        level: chief.level,
        xp: chief.xp,
        xpApproved: chief.xpApproved,
      }
    : null;
  const book = finite(unit?.book);
  const enriched = finite(unit?.enriched);
  const pending = finite(unit?.pending);
  const rooms = [
    {
      id: `${cellId}-office`,
      label: 'Poste de commandement · orchestrateur',
      kind: 'office',
      agentId: chief?.id || null,
      status: chief?.status || context.cellStatus,
      busy: chief?.busy || false,
      lastResult: chief?.lastResult || null,
      lastError: chief?.lastError || null,
      lastRunAt: chief?.lastRunAt || null,
      level: chief?.level || null,
    },
    ...roleAgents.map((agent) => roomFor(agent, agent.name, 'role')),
    ...(unitAgent ? [roomFor(unitAgent, `${code} · UNITÉ`, 'unit')] : []),
    ...(teamAgents.length
      ? [
          {
            id: `${cellId}-team`,
            label: `Salle d’intégration · ${team?.name || code}`,
            kind: 'team',
            agentId: teamAgents[0]?.id || null,
            status: team?.status || teamAgents[0]?.status || 'idle',
            busy: false,
            lastResult: team?.lastError || null,
            lastError: null,
            lastRunAt: iso(team?.lastRunAt),
            level: teamAgents[0]?.level || null,
            agents: teamAgents.map((agent) => ({
              id: agent.id,
              name: agent.name,
              status: agent.status,
              level: agent.level,
            })),
          },
        ]
      : []),
    ...(nightAgents.length
      ? [
          {
            id: `${cellId}-night`,
            label: 'Quart de nuit',
            kind: 'night',
            agentId: nightAgents[0]?.id || null,
            status: teamStatus,
            busy: false,
            lastResult: null,
            lastError: null,
            lastRunAt: null,
            level: nightAgents[0]?.level || null,
            agents: nightAgents.map((agent) => ({
              id: agent.id,
              name: agent.name,
              status: agent.status,
              level: agent.level,
            })),
          },
        ]
      : []),
    {
      id: `${cellId}-meeting`,
      label: 'Salle de concertation',
      kind: 'meeting',
      agentId: null,
      status: threads.length ? 'used' : 'ready',
      busy: false,
      lastResult: threads.length
        ? `${threads[threads.length - 1].from} → ${threads[threads.length - 1].to} : ${threads[threads.length - 1].text}`
        : null,
      lastError: null,
      lastRunAt: iso(threads[threads.length - 1]?.at),
      level: null,
      messages: threads.slice(-4).map((message) => ({
        at: iso(message.at),
        from: text(message.from, 40),
        to: text(message.to, 40),
        text: text(message.text, 240),
        status: text(message.status, 24),
      })),
    },
    {
      id: `${cellId}-jarvis`,
      label: 'Annexe JARVIS',
      kind: 'jarvis',
      agentId: null,
      status: helperActive ? 'working' : 'ready',
      busy: helperActive > 0,
      lastResult: helpers.length
        ? `${helperActive} main(s) active(s) · ${helperDone} faite(s) · ${helperFailed} échec(s)`
        : 'aucune main ouverte',
      lastError: null,
      lastRunAt: null,
      level: null,
    },
    {
      id: `${cellId}-rest`,
      label: 'Salle de repos',
      kind: 'rest',
      agentId: null,
      status: 'ready',
      busy: false,
      lastResult: 'occupation non mesurée',
      lastError: null,
      lastRunAt: null,
      level: null,
      capacity: null,
    },
    {
      id: `${cellId}-training`,
      label: 'Salle d’entraînement',
      kind: 'training',
      agentId: null,
      status: 'ready',
      busy: false,
      lastResult:
        context.skillsCount === null
          ? 'catalogue de skills non mesuré'
          : `${context.skillsCount} compétence(s) disponible(s)`,
      lastError: null,
      lastRunAt: null,
      level: null,
    },
  ];
  return {
    id: cellId,
    code,
    name: cellName(cellId, faction, team),
    flag:
      faction?.flag ||
      (isCountryCell(cellId) ? '' : kind === 'night' ? '☾' : '◈'),
    kind,
    status: context.cellStatus,
    statusLabel: statusLabel(context.cellStatus),
    cycle: finite(faction?.cycle),
    progress:
      rolesTotal > 0
        ? Math.round((rolesOk / rolesTotal) * 100)
        : finite(team?.assigned) > 0
          ? Math.round((Number(team.reviewed) || 0) / Number(team.assigned) * 100)
          : null,
    rolesOk,
    rolesTotal,
    lastRunAt: iso(lastRunAt || faction?.lastRunAt || team?.lastRunAt),
    mission: faction?.mission
      ? {
          role: text(faction.mission.role, 40),
          label: text(faction.mission.label, 60),
          text: text(faction.mission.text, 220),
          at: iso(faction.mission.at),
        }
      : team?.focus
        ? {
            role: 'integration',
            label: 'Intégration',
            text: `${Number(team.reviewed) || 0} revu(s) · ${Number(team.assigned) || 0} assigné(s)`,
            at: iso(team.lastRunAt),
          }
        : null,
    orchestrator,
    orchestratorPresent: Boolean(orchestrator?.id),
    // `ultron` reste le nom historique du chef de bataillon ; c'est le même
    // agent que l'orchestrateur d'étage, pas un second personnage.
    ultron: orchestrator,
    jarvis: {
      active: helperActive,
      done: helperDone,
      failed: helperFailed,
      decisions: Array.isArray(jarvis?.decisions) ? jarvis.decisions.length : 0,
      multiplier: finite(jarvis?.multiplier),
      helpers: helpers.slice(-4).map((helper) => ({
        id: text(helper.id, 80),
        label: text(helper.label, 80),
        role: text(helper.role, 40),
        status: text(helper.status, 24),
        mission: text(helper.mission, 180),
        result: text(helper.result || helper.error || helper.reason, 220),
      })),
    },
    production: {
      runs: runs.length,
      runsDone,
      runsFailed,
      tasksDone,
      deliverables: deliverables.length,
      fiches: book,
      enriched,
      pending,
      measured: runsDone + tasksDone + deliverables.length,
      workLevel,
      workLevelLabel: `niveau ${workLevel} · ${deliverables.length} livrable(s)`,
      ratings,
      xpApproved,
      maxAgentLevel: maxLevel,
      averageAgentLevel: avgLevel,
      levelsKnown: levels.length,
      orchestratorId: orchestrator?.id || null,
      orchestratorStatus: orchestrator?.status || null,
      orchestratorPresent: Boolean(orchestrator?.id),
    },
    agents,
    rooms,
    deliverables,
    districts: null,
  };
}

function threadFor(root, code) {
  if (!/^[A-Z]{2}$/.test(code)) return [];
  return readJsonl(join(root, '.gev', 'factions', code, 'thread.ndjson')).slice(-6);
}

function cellX(col) {
  return col * CITY_CELL_W + Math.floor(col / CITY_BLOCK_COLS) * CITY_GAP;
}

function cellY(row) {
  return row * (CITY_CELL_H + CITY_GAP);
}

function amenityX(slot) {
  return 3 + (slot - 1) * (CITY_AMENITY_W + 6);
}

function layoutFor(slot) {
  const col = slot % CITY_COLUMNS;
  const row = Math.floor(slot / CITY_COLUMNS);
  return {
    col,
    row,
    x: cellX(col),
    y: cellY(row),
    w: CITY_CELL_W,
    h: CITY_CELL_H,
  };
}

function countDirs(path) {
  try {
    return readdirSync(path, { withFileTypes: true }).length;
  } catch {
    return null;
  }
}

function readMcpMetrics(root) {
  const discovery = readJson(join(root, '.gev', 'discovery', 'mcp-state.json'), {});
  const clients = readJson(join(root, '.gev', 'credentials', 'mcp-clients.json'), {});
  const recipes = countDirs(join(root, '.gev', 'mcp', 'recipes'));
  const serverCount = Array.isArray(discovery?.servers)
    ? discovery.servers.length
    : discovery?.servers && typeof discovery.servers === 'object'
      ? Object.keys(discovery.servers).length
      : null;
  const clientCount = Array.isArray(clients?.clients)
    ? clients.clients.length
    : clients?.clients && typeof clients.clients === 'object'
      ? Object.keys(clients.clients).length
      : null;
  const pendingCount = Array.isArray(clients?.pending)
    ? clients.pending.length
    : clients?.pending && typeof clients.pending === 'object'
      ? Object.keys(clients.pending).length
      : null;
  return {
    servers: serverCount,
    clients: clientCount,
    pending: pendingCount,
    recipes,
    lastRunAt: iso(discovery?.lastRunAt),
  };
}

const AUTO_COUNTRY_BATCH = 10;
const ROLE_LABELS = {
  veille: 'Veille',
  recensement: 'Recensement',
  collecte: 'Collecte',
  enrichissement: 'Enrichissement',
  juridictions: 'Juridictions',
  connecteurs: 'Connecteurs',
  sources: 'Sources',
  macro: 'Macro',
  controle: 'Contrôle',
};
const ROOM_W = 24;
const ROOM_H = 19;
const ROOM_GAP = 2;
const ROOM_PAD = 3;

const BUILDING_META = [
  {
    id: 'pays',
    label: 'Pays & recherche',
    short: 'PAYS',
    glyph: '⌖',
    description:
      'Un étage par pays. Chaque étage est un bataillon : son poste de commandement, ses neuf équipes et son unité d’acquisition. Les étages de support (nuit, forge, intégration) sont marqués comme tels.',
  },
  {
    id: 'document',
    label: 'Document mère',
    short: 'DOCUMENT',
    glyph: '▤',
    description:
      'Les six volumes du dossier ATLAS / StarNet, page par page : 114 pages réelles, ni résumé ni page inventée.',
  },
  {
    id: 'commerce',
    label: 'Exploitation commerciale',
    short: 'COMMERCE',
    glyph: '◇',
    description:
      'Aucun catalogue pré-rempli. Chaque étage vient d’une proposition d’agent tirée d’un livrable de Pays & recherche — quoi inventer, où et comment. Le propriétaire approuve avant construction ; sans proposition approuvée, le bâtiment reste vide.'
  },
  {
    id: 'services',
    label: 'Services & boutiques',
    short: 'SERVICES',
    glyph: '◫',
    description:
      'Les activités où l’outil sert de prescripteur ne sont pas pré-listées. Un agent propose quoi inventer, où et comment à partir d’un livrable de Pays & recherche ; le propriétaire approuve ; chaque étage construit est alors tracé par son run source.'
  },
];

const BUILDING_BY_ID = new Map(BUILDING_META.map((building) => [building.id, building]));

function zeroProduction() {
  return {
    runs: 0,
    runsDone: 0,
    runsFailed: 0,
    tasksDone: 0,
    deliverables: 0,
    fiches: null,
    enriched: null,
    pending: null,
    measured: 0,
    workLevel: 1,
    workLevelLabel: 'niveau 1 · 0 livrable',
    ratings: 0,
    xpApproved: 0,
    maxAgentLevel: null,
    averageAgentLevel: null,
    levelsKnown: 0,
  };
}

function layoutRooms(rooms, requestedCols = 4) {
  const count = Array.isArray(rooms) ? rooms.length : 0;
  const cols = Math.max(1, Math.min(Number(requestedCols) || 4, Math.max(1, count), 6));
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = ROOM_PAD * 2 + cols * ROOM_W + Math.max(0, cols - 1) * ROOM_GAP;
  const height = ROOM_PAD * 2 + rows * ROOM_H + Math.max(0, rows - 1) * ROOM_GAP;
  rooms.forEach((room, index) => {
    room.x = ROOM_PAD + (index % cols) * (ROOM_W + ROOM_GAP);
    room.y = ROOM_PAD + Math.floor(index / cols) * (ROOM_H + ROOM_GAP);
    room.w = ROOM_W;
    room.h = ROOM_H;
  });
  return { w: width, h: height, cols, rows };
}

function decorateRoom(room, cell) {
  const agent = room.agentId
    ? (cell.agents || []).find((row) => row.id === room.agentId)
    : null;
  return {
    ...room,
    agentName: agent?.name || null,
    agentRole: agent?.role || null,
    agentStatus: agent?.status || room.status || null,
    agentLevel: agent?.level ?? null,
    agentXp: agent?.xp ?? null,
    agentDeliverables: agent?.deliverables ?? null,
  };
}

function buildCountryFloor({ cell, index, batch, now }) {
  const state = batch?.states?.[cell.code] || { state: 'queued', rank: null };
  const floorId = `pays-${cell.code}`;
  // Une seule identité par salle : `placementOf` et la carte doivent pointer
  // exactement le même endroit. Les salles de rôle gardent l'id du modèle
  // (`<agent>-room`), les salles communes prennent l'id de l'étage.
  const commonRoomId = (room) => {
    if (room.kind === 'office') return `${floorId}-office`;
    if (room.kind === 'team') return `${floorId}-team`;
    if (room.kind === 'night') return `${floorId}-night`;
    if (room.kind === 'unit') return `${floorId}-unit`;
    if (room.kind === 'meeting') return `${floorId}-meeting`;
    if (room.kind === 'jarvis') return `${floorId}-jarvis`;
    if (room.kind === 'rest') return `${floorId}-rest`;
    if (room.kind === 'training') return `${floorId}-training`;
    return room.id;
  };
  const rooms = (cell.rooms || []).map((room) => {
    const decorated = decorateRoom(room, cell);
    if (decorated.kind === 'role') {
      decorated.label = ROLE_LABELS[decorated.agentRole] || decorated.label;
    } else if (decorated.kind === 'office') {
      decorated.label = 'Poste de commandement · orchestrateur';
    }
    return {
      ...decorated,
      id: commonRoomId(room),
      building: 'pays',
      floorId,
      floor: index,
      floorCode: cell.code,
      floorName: cell.name,
    };
  });
  const unitAgent = (cell.agents || []).find((agent) => agent.kind === 'unit') || null;
  let unitRoom = rooms.find((room) => room.kind === 'unit') || null;
  if (!unitRoom) {
    const production = cell.production || {};
    unitRoom = {
      id: `${floorId}-unit`,
      kind: 'unit',
      label: 'Unité d’acquisition',
      status: cell.status,
      statusLabel: cell.statusLabel,
      busy: false,
      agentId: unitAgent?.id || null,
      agentName: unitAgent?.name || null,
      lastResult:
        production.fiches === null || production.fiches === undefined
          ? 'unité non mesurée dans country-army.json'
          : `${production.fiches} fiche(s) · ${production.enriched ?? '—'} enrichie(s) · ${production.pending ?? '—'} en attente`,
      lastError: null,
      lastRunAt: cell.lastRunAt,
      metrics: [
        { label: 'fiches', value: production.fiches ?? null },
        { label: 'enrichies', value: production.enriched ?? null },
        { label: 'attente', value: production.pending ?? null },
      ],
      building: 'pays',
      floorId,
      floor: index,
      floorCode: cell.code,
      floorName: cell.name,
    };
    rooms.push(unitRoom);
  }
  // Une seule identité de salle pour que `placementOf` et la carte parlent du
  // même endroit, que l'unité vienne de buildCell ou soit ajoutée ici.
  if (unitRoom) {
    unitRoom.id = `${floorId}-unit`;
    unitRoom.agentId = unitRoom.agentId || unitAgent?.id || null;
    unitRoom.agentName = unitRoom.agentName || unitAgent?.name || null;
  }
  // Fifteen rooms read better in three columns: on the narrow preview panel a
  // fourth column shrinks every label below nine pixels.
  const layout = layoutRooms(rooms, rooms.length > 16 ? 4 : 3);
  return {
    id: `pays-${cell.code}`,
    building: 'pays',
    index,
    code: cell.code,
    flag: cell.flag || '',
    label: `ÉTAGE ${String(index).padStart(2, '0')}`,
    name: cell.name,
    theme: `${cell.agents.length} agent${cell.agents.length > 1 ? 's' : ''} · ${rooms.length} salles`,
    status: cell.status,
    statusLabel: cell.statusLabel,
    kind: cell.kind,
    agents: cell.agents.length,
    agentList: cell.agents,
    rolesOk: cell.rolesOk,
    rolesTotal: cell.rolesTotal,
    progress: cell.progress,
    production: cell.production,
    deliverables: cell.deliverables,
    lastRunAt: cell.lastRunAt,
    mission: cell.mission,
    cycle: cell.cycle,
    jarvis: cell.jarvis,
    orchestrator: cell.orchestrator || null,
    orchestratorPresent: Boolean(cell.orchestrator?.id),
    ultron: cell.ultron,
    batch: state,
    rooms,
    // Tous les agents de la cellule ont un poste (reçu de dotation), pas
    // seulement les salles qui portent un agentId : l'équipe et l'unité
    // comptent aussi leurs membres.
    agentsPlaced: cell.agents.length,
    agentsTotal: cell.agents.length,
    world: { w: layout.w, h: layout.h },
    layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
    metrics: [
      { label: 'agents', value: cell.agents.length },
      { label: 'rôles', value: `${cell.rolesOk}/${cell.rolesTotal}` },
      { label: 'livrables', value: cell.production.deliverables },
      { label: 'travail', value: cell.production.measured },
    ],
  };
}

/**
 * Read the master document without summarising it. The file is the concatenation
 * of six PDFs; each page carries its own footer marker. Volume 01 uses
 * “1 / 19”, volumes 02–06 use “Page 1 / 22”. A page that has no marker is not
 * invented: it is simply absent.
 */
function readDossierPages(root) {
  const file = join(root, 'docs', 'ATLAS-STARNET-DOSSIER.txt');
  if (!existsSync(file)) return null;
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  if (!text.trim()) return null;
  const covers = [];
  const coverPattern =
    /ATLAS\s*\/\s*STARNET\s*-\s*Volume\s*(\d{2})\s*-\s*Conception proposée\s*Page\s+1\s*\/\s*(\d+)/g;
  let cover;
  while ((cover = coverPattern.exec(text))) {
    covers.push({ id: String(cover[1]), index: cover.index, of: Number(cover[2]) || null });
  }
  const starts = covers.length ? covers.slice() : [];
  if (!starts.length || starts[0].id !== '01') {
    starts.unshift({ id: '01', index: 0, of: 19 });
  }
  const volumes = [];
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = index + 1 < starts.length ? starts[index + 1].index : text.length;
    const chunk = text.slice(start.index, end);
    const markers =
      start.id === '01'
        ? [...chunk.matchAll(/ATLAS\s*·\s*Proposition de conception\s*·\s*25 novembre 2026\s*(\d+)\s*\/\s*(\d+)/g)]
        : [...chunk.matchAll(/Page\s+(\d+)\s*\/\s*(\d+)/g)];
    const pages = [];
    let previousEnd = 0;
    for (const marker of markers) {
      const number = Number(marker[1]) || pages.length + 1;
      const of = Number(marker[2]) || null;
      let body = chunk.slice(previousEnd, marker.index).replace(/\s+/g, ' ').trim();
      // The running header repeats on every page; it is furniture, not content.
      body = body
        .replace(/^ATLAS\s*\/\s*STARNET\s*-\s*VOLUME\s*\d+\s*/i, '')
        .replace(/^ATLAS\s*·\s*Proposition de conception\s*·\s*25 novembre 2026\s*/i, '')
        .trim();
      pages.push({ n: number, of, text: body.slice(0, 460) });
      previousEnd = marker.index + marker[0].length;
    }
    if (pages.length) volumes.push({ id: start.id, pages });
  }
  const total = volumes.reduce((sum, volume) => sum + volume.pages.length, 0);
  return { file: 'docs/ATLAS-STARNET-DOSSIER.txt', volumes, pages: total };
}

function buildDocumentBuilding(root) {
  const dossier = readDossierPages(root);
  const roadmap = readJson(join(root, 'data', 'starnet', 'roadmap.json'));
  const metaById = new Map(
    (Array.isArray(roadmap?.volumes) ? roadmap.volumes : []).map((volume) => [
      String(volume.id).padStart(2, '0'),
      volume,
    ]),
  );
  const floors = [];
  (dossier?.volumes || []).forEach((volume, volumeIndex) => {
    const index = volumeIndex + 1;
    const meta = metaById.get(volume.id) || null;
    const floorId = `document-${volume.id}`;
    const rooms = volume.pages.map((page) => ({
      id: `${floorId}-p${page.n}`,
      kind: 'page',
      label: `Page ${page.n}`,
      short: `P.${page.n}`,
      status: 'done',
      statusLabel: 'documentée',
      agentId: null,
      agentName: null,
      page: page.n,
      pageOf: page.of,
      excerpt: page.text,
      note: null,
      building: 'document',
      floorId,
      floor: index,
      floorCode: `V${volume.id}`,
      floorName: meta?.title || `Volume ${volume.id}`,
      metrics: [
        { label: 'page', value: `${page.n}/${page.of ?? '—'}` },
        { label: 'caractères', value: page.text.length },
      ],
    }));
    const layout = layoutRooms(rooms, 4);
    floors.push({
      id: floorId,
      building: 'document',
      index,
      code: `V${volume.id}`,
      label: `VOLUME ${volume.id}`,
      name: meta?.title || `Volume ${volume.id}`,
      theme: meta?.role || 'document de conception',
      status: 'done',
      statusLabel: 'documenté',
      kind: 'document',
      agents: 0,
      agentList: [],
      rolesOk: 0,
      rolesTotal: 0,
      progress: 100,
      production: zeroProduction(),
      deliverables: [],
      lastRunAt: null,
      mission: null,
      cycle: null,
      jarvis: null,
      orchestrator: null,
      orchestratorPresent: false,
      ultron: null,
      batch: null,
      pages: rooms.length,
      rooms,
      world: { w: layout.w, h: layout.h },
      layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
      metrics: [
        { label: 'pages', value: rooms.length },
        { label: 'volume', value: volume.id },
      ],
    });
  });
  return { dossier, floors };
}

/*
 * L'exploitation commerciale et les services ne sont pas des catalogues
 * pré-remplis. Un agent propose quoi inventer, où et comment à partir d'un
 * livrable réel de Pays & recherche ; le propriétaire approuve ; alors
 * seulement un étage et ses salles existent. Sans proposition approuvée, le
 * bâtiment a zéro étage — un vide mesuré, pas un scénario déguisé.
 */
const ACTIVITY_RULE =
  'Aucun étage n’est créé d’avance. Un agent propose quoi inventer, où et comment à partir d’un livrable de Pays & recherche ; le propriétaire approuve ; l’étage et ses salles sont alors construits.';

function readActivityProposals(root, building) {
  const source = '.gev/starnet/activities.json';
  const payload = readJson(join(root, '.gev', 'starnet', 'activities.json'));
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.proposals)
      ? payload.proposals
      : [];
  const mine = rows.filter(
    (row) => row && typeof row === 'object' && String(row.building || '') === building,
  );
  return {
    source,
    fileFound: Boolean(payload),
    total: mine.length,
    approved: mine.filter((row) => row.approvedByOwner === true),
    pending: mine.filter((row) => row.approvedByOwner !== true),
  };
}

function proposalSummary(proposals) {
  return {
    source: proposals.source,
    fileFound: proposals.fileFound,
    total: proposals.total,
    approved: proposals.approved.length,
    pending: proposals.pending.length,
  };
}

function activityNote(proposals) {
  if (!proposals.fileFound)
    return `Aucune proposition déposée : ${proposals.source} est absent. ${ACTIVITY_RULE}`;
  if (proposals.total === 0)
    return `Aucune proposition d’activité déposée. ${ACTIVITY_RULE}`;
  return `${proposals.total} proposition(s) · ${proposals.approved.length} approuvée(s) · ${proposals.pending.length} en attente d’approbation. ${ACTIVITY_RULE}`;
}

function proposalText(value, max = 240) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

function buildActivityFloors(proposals, building) {
  return proposals.approved.map((proposal, index) => {
    const floorNumber = index + 1;
    const floorId = `${building}-${String(proposal.id || floorNumber).replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
    const name = proposalText(proposal.label) || proposalText(proposal.what) || 'activité sans nom';
    const rooms = [
      {
        kind: 'activity',
        label: 'Quoi inventer',
        value: proposalText(proposal.what) || proposalText(proposal.label),
      },
      { kind: 'place', label: 'Où', value: proposalText(proposal.where) },
      { kind: 'method', label: 'Comment', value: proposalText(proposal.how) },
    ]
      .filter((room) => room.value)
      .map((room, roomIndex) => ({
        id: `${floorId}-${room.kind}-${roomIndex + 1}`,
        kind: room.kind,
        label: room.label,
        short: room.label,
        status: 'approved',
        statusLabel: 'approuvé par le propriétaire',
        agentId: proposal.agentId ? String(proposal.agentId) : null,
        agentName: proposalText(proposal.agentName, 80),
        note: room.value,
        sourceRunId: proposalText(proposal.sourceRunId, 120),
        building,
        floorId,
        floor: floorNumber,
        floorName: name,
        metrics: [],
      }));
    const layout = layoutRooms(rooms, 3);
    const missing = [
      !proposalText(proposal.what) && !proposalText(proposal.label) ? 'quoi' : null,
      !proposalText(proposal.where) ? 'où' : null,
      !proposalText(proposal.how) ? 'comment' : null,
    ].filter(Boolean);
    return {
      id: floorId,
      building,
      index: floorNumber,
      code: String(proposal.id || floorNumber).slice(0, 12).toUpperCase(),
      label: `ÉTAGE ${String(floorNumber).padStart(2, '0')}`,
      name,
      theme:
        [proposalText(proposal.where, 80), proposalText(proposal.how, 120)]
          .filter(Boolean)
          .join(' · ') || 'proposition approuvée',
      status: 'approved',
      statusLabel: 'approuvé par le propriétaire',
      kind: building,
      agents: 0,
      agentList: [],
      rolesOk: 0,
      rolesTotal: 0,
      progress: null,
      production: zeroProduction(),
      deliverables: [],
      lastRunAt: null,
      mission: null,
      cycle: null,
      jarvis: null,
      orchestrator: null,
      orchestratorPresent: false,
      ultron: null,
      batch: null,
      proposal: {
        id: proposalText(proposal.id, 80),
        sourceRunId: proposalText(proposal.sourceRunId, 120),
        approvedAt: iso(proposal.approvedAt),
      },
      missing,
      rooms,
      world: { w: layout.w, h: layout.h },
      layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
      metrics: [
        { label: 'proposition', value: proposalText(proposal.id, 40) || 'sans id' },
        { label: 'run source', value: proposalText(proposal.sourceRunId, 40) },
        { label: 'champs manquants', value: missing.length ? missing.join(', ') : null },
      ],
    };
  });
}

function buildBatch(countryCells, factionsState, now = Date.now()) {
  const records = factionsState?.factions || {};
  const rows = countryCells.map((cell) => {
    const faction = records[cell.code] || {};
    const roles = Object.values(faction.roles || {});
    const busy =
      Boolean(faction.runningRole) || roles.some((role) => role?.busy === true);
    const retry = roles.some(
      (role) =>
        role?.status === 'retrying' ||
        role?.status === 'blocked' ||
        role?.status === 'error' ||
        Boolean(role?.lastError),
    );
    return {
      code: cell.code,
      name: cell.name,
      busy,
      retry,
      cycle: Number(faction.cycle) || 0,
      lastRunAt: Number(faction.lastRunAt) || 0,
      trigger: faction.lastTrigger || null,
      triggerAt: Number(faction.lastTriggerAt) || 0,
    };
  });
  const running = rows.filter((row) => row.busy).map((row) => row.code);
  const manual = rows
    .filter(
      (row) =>
        row.trigger === 'manual' &&
        row.triggerAt > 0 &&
        now - row.triggerAt < 3_600_000,
    )
    .map((row) => row.code);
  const queue = rows
    .filter((row) => !running.includes(row.code) && !manual.includes(row.code))
    .sort(
      (left, right) =>
        Number(right.retry) - Number(left.retry) ||
        left.cycle - right.cycle ||
        left.lastRunAt - right.lastRunAt ||
        left.code.localeCompare(right.code),
    );
  const next = queue.slice(0, AUTO_COUNTRY_BATCH).map((row) => row.code);
  const states = {};
  for (const code of running) states[code] = { state: 'running', rank: null };
  for (const code of manual) states[code] = { state: 'manual', rank: null };
  next.forEach((code, index) => {
    if (!states[code]) states[code] = { state: 'next', rank: index + 1 };
  });
  return {
    autoLimit: AUTO_COUNTRY_BATCH,
    running,
    manual,
    next,
    queued: Math.max(0, queue.length - next.length),
    countries: rows.length,
    states,
    note: `L’automatique traite ${AUTO_COUNTRY_BATCH} pays par lot, comme des applications installées par paquets. Un déclenchement du propriétaire passe devant le lot.`,
  };
}

function buildingTotals(floors) {
  const rooms = floors.reduce((total, floor) => total + (floor.rooms?.length || 0), 0);
  return {
    floors: floors.length,
    rooms,
    agents: floors.reduce((total, floor) => total + (Number(floor.agents) || 0), 0),
    pages: floors.reduce((total, floor) => total + (Number(floor.pages) || 0), 0),
    activities: floors.reduce(
      (total, floor) =>
        total + (floor.rooms || []).filter((room) => room.kind === 'activity').length,
      0,
    ),
    working: floors.filter((floor) => floor.status === 'working').length,
    situation: floors.filter((floor) => floor.status === 'situation').length,
    deliverables: floors.reduce(
      (total, floor) => total + (floor.production?.deliverables || 0),
      0,
    ),
  };
}

function floorSummary(floor) {
  return {
    id: floor.id,
    building: floor.building,
    index: floor.index,
    code: floor.code,
    label: floor.label,
    name: floor.name,
    theme: floor.theme,
    status: floor.status,
    statusLabel: floor.statusLabel,
    cells: floor.rooms?.length || 0,
    rooms: floor.rooms?.length || 0,
    agents: floor.agents || 0,
    working: floor.status === 'working' ? 1 : 0,
    situation: floor.status === 'situation' ? 1 : 0,
    deliverables: floor.production?.deliverables || 0,
    pages: floor.pages || 0,
    orchestrator: floor.orchestrator || null,
    orchestratorPresent: Boolean(floor.orchestrator?.id),
    agentsPlaced: floor.agentsPlaced ?? null,
    facility: null,
    forums: [],
    core: null,
    batch: floor.batch || null,
  };
}

function buildCity({
  root = process.cwd(),
  workspace = process.env.STARNET_WORKSPACE || join(root, '.starnet-workspace'),
} = {}) {
  const roster = readJson(join(workspace, 'agent.roster.json'));
  const save = readJson(join(workspace, 'agent.save.json'));
  const rosterRows = Array.isArray(roster?.agents) ? roster.agents : [];
  const savedRows = Array.isArray(save?.doc?.agents) ? save.doc.agents : [];
  if (!rosterRows.length) {
    return {
      version: CITY_VERSION,
      available: false,
      asOf: null,
      source: '.starnet-workspace/agent.roster.json',
      totals: null,
      buildings: [],
      floors: [],
      batch: null,
      cores: null,
      recent: [],
      top: [],
      note: 'Aucun roster StarNet lisible : la cité ne peut pas être construite.',
    };
  }
  const savedById = new Map(savedRows.map((row) => [String(row.id || ''), row]));
  const factionsState = readJson(join(root, '.gev', 'agents', 'factions.json'));
  const teamsState = readJson(join(root, '.gev', 'agents', 'integration-army.json'));
  const unitsState = readJson(join(root, '.gev', 'agents', 'country-army.json'));
  const stewardState = readJson(join(root, '.gev', 'steward', 'state.json'));
  const runs = readJsonl(join(workspace, 'runs.jsonl'));
  const runsByAgent = new Map();
  for (const run of runs) {
    const agentId = String(run?.agentId || '');
    if (!agentId) continue;
    if (!runsByAgent.has(agentId)) runsByAgent.set(agentId, []);
    runsByAgent.get(agentId).push(run);
  }
  const deliverables = readDeliverables(root);
  const ratingRows = readJsonl(join(workspace, 'growth-ratings.jsonl'));
  const ratingsByRun = new Map();
  const ledgerXpByAgent = new Map();
  for (const row of ratingRows) {
    if (!row || !row.runId) continue;
    ratingsByRun.set(String(row.runId), row);
    for (const entry of Array.isArray(row.entries) ? row.entries : []) {
      const agentId = String(entry?.agentId || '');
      if (!agentId) continue;
      // `delta` est un nombre de points de croissance, pas des XP : le moteur
      // du harness vaut 10 XP par point. Sans ce facteur, un agent ayant
      // produit 5 fiches semblait n'avoir que 5 XP au lieu de 50.
      ledgerXpByAgent.set(
        agentId,
        (ledgerXpByAgent.get(agentId) || 0) + (Number(entry.delta) || 0) * 10,
      );
    }
  }
  const deliverablesByAgent = new Map();
  for (const deliverable of deliverables) {
    const rating = deliverable.runId ? ratingsByRun.get(deliverable.runId) : null;
    deliverable.rated = Boolean(rating);
    deliverable.verdict = rating?.verdict || null;
    deliverable.ratedAt = iso(rating?.ts);
    if (!deliverablesByAgent.has(deliverable.agentId))
      deliverablesByAgent.set(deliverable.agentId, []);
    deliverablesByAgent.get(deliverable.agentId).push(deliverable);
  }
  const skillsCount = countDirs(join(root, '.agents', 'skills'));
  const mcp = readMcpMetrics(root);
  const byCell = buildAgentsByCell(rosterRows, savedById);
  const heroRow = rosterRows.find((row) => String(row?.agentId || '') === 'agent') || null;
  const hero = heroRow
    ? agentRow(heroRow, savedById.get('agent'), {
        faction: null,
        team: null,
        unit: null,
        runsByAgent,
        deliverablesByAgent,
        ratingsByRun,
        ledgerXpByAgent,
        cellStatus: 'hero',
      })
    : null;
  const cells = [...byCell.entries()]
    .map(([cellId, rows]) => {
      const code = codeOf(cellId);
      const faction = isCountryCell(cellId)
        ? factionsState?.factions?.[code] || null
        : null;
      const team = teamsState?.teams?.[code] || null;
      const unit = isCountryCell(cellId) ? unitsState?.units?.[code] || null : null;
      return buildCell({
        cellId,
        rows,
        savedById,
        faction,
        team,
        unit,
        runsByAgent,
        deliverablesByAgent,
        ratingsByRun,
        ledgerXpByAgent,
        skillsCount,
        threads: isCountryCell(cellId) ? threadFor(root, code) : [],
        root,
      });
    })
    .sort((left, right) => left.name.localeCompare(right.name, 'fr'));

  const countryCells = cells.filter((cell) => cell.kind === 'country');
  const supportCells = cells.filter((cell) => cell.kind !== 'country');
  const batch = buildBatch(countryCells, factionsState);
  const countryFloors = countryCells.map((cell, index) =>
    buildCountryFloor({ cell, index: index + 1, batch, now: Date.now() }),
  );
  const supportFloors = supportCells.map((cell, index) =>
    buildCountryFloor({
      cell,
      index: countryFloors.length + index + 1,
      batch,
      now: Date.now(),
    }),
  );
  supportFloors.forEach((floor) => {
    floor.kind = 'support';
    floor.label = `ÉTAGE ${String(floor.index).padStart(2, '0')} · ${String(floor.name || 'SUPPORT').toUpperCase()} — SUPPORT`;
    floor.theme = `support · ${floor.theme}`;
    floor.batch = null;
  });
  const documentBuilding = buildDocumentBuilding(root);
  const commerceProposals = readActivityProposals(root, 'commerce');
  const serviceProposals = readActivityProposals(root, 'services');
  const commerceFloors = buildActivityFloors(commerceProposals, 'commerce');
  const serviceFloors = buildActivityFloors(serviceProposals, 'services');

  const buildings = [
    {
      ...BUILDING_META[0],
      totals: buildingTotals([...countryFloors, ...supportFloors]),
      countries: countryFloors.length,
      support: supportFloors.length,
      floors: [...countryFloors, ...supportFloors],
    },
    {
      ...BUILDING_META[1],
      totals: buildingTotals(documentBuilding.floors),
      dossier: {
        file: documentBuilding.dossier?.file || null,
        pages: documentBuilding.dossier?.pages ?? 0,
        volumes: documentBuilding.dossier?.volumes?.length ?? 0,
      },
      floors: documentBuilding.floors,
    },
    {
      ...BUILDING_META[2],
      totals: buildingTotals(commerceFloors),
      proposals: proposalSummary(commerceProposals),
      note: activityNote(commerceProposals),
      floors: commerceFloors,
    },
    {
      ...BUILDING_META[3],
      totals: buildingTotals(serviceFloors),
      proposals: proposalSummary(serviceProposals),
      note: activityNote(serviceProposals),
      floors: serviceFloors,
    },
  ];
  const allFloors = buildings.flatMap((building) => building.floors);
  const rooms = allFloors.reduce((total, floor) => total + (floor.rooms?.length || 0), 0);
  const countryFloorSummaries = countryFloors.map(floorSummary);
  const totalAgents =
    cells.reduce((total, cell) => total + cell.agents.length, 0) + (hero ? 1 : 0);
  // The server cannot see the browser's live body list; writing savedRows.length
  // here would claim 2 205 spawned bodies when the station draws far fewer.
  const harnessAgents = null;
  const totalRuns = runs.length;
  const totalRunsDone = runs.filter(
    (run) => run.outcome === 'succeeded' || run.reason === 'done',
  ).length;
  const totalTasks = cells.reduce(
    (total, cell) => total + (cell.production.tasksDone || 0),
    0,
  );
  const xpApproved = cells.reduce(
    (total, cell) => total + (cell.production.xpApproved || 0),
    0,
  );
  const ratings = cells.reduce(
    (total, cell) => total + (cell.production.ratings || 0),
    0,
  );
  const levels = cells
    .flatMap((cell) => cell.agents.map((agent) => Number(agent.level)))
    .filter((level) => Number.isFinite(level) && level > 0);
  const top = [...countryFloors]
    .sort(
      (left, right) =>
        right.production.measured - left.production.measured ||
        String(right.lastRunAt || '').localeCompare(String(left.lastRunAt || '')),
    )
    .slice(0, 12)
    .map((floor) => ({
      id: floor.id,
      code: floor.code,
      name: floor.name,
      flag: floor.flag,
      status: floor.status,
      measured: floor.production.measured,
      workLevel: floor.production.workLevel,
      runsDone: floor.production.runsDone,
      deliverables: floor.production.deliverables,
      lastRunAt: floor.lastRunAt,
    }));
  const recentRuns = runs
    .slice(-12)
    .reverse()
    .map((run) => ({
      agentId: String(run.agentId || ''),
      runId: text(run.runId, 120),
      reason: text(run.reason, 40),
      outcome: text(run.outcome, 60),
      startedAt: iso(run.startedAt),
      endedAt: iso(run.endedAt),
      turns: finite(run.turns),
    }));
  const recentDeliverables = deliverables.slice(-12).reverse();
  const jarvisTotals = cells.reduce(
    (totals, cell) => ({
      active: totals.active + (cell.jarvis?.active || 0),
      done: totals.done + (cell.jarvis?.done || 0),
      failed: totals.failed + (cell.jarvis?.failed || 0),
      decisions: totals.decisions + (cell.jarvis?.decisions || 0),
      cellsWithHands:
        totals.cellsWithHands + (cell.jarvis?.active > 0 ? 1 : 0),
      threads:
        totals.threads +
        (cell.rooms.find((room) => room.kind === 'meeting')?.messages?.length ? 1 : 0),
    }),
    { active: 0, done: 0, failed: 0, decisions: 0, cellsWithHands: 0, threads: 0 },
  );
  const awake = countryFloors.filter((floor) => floor.lastRunAt).length;
  const asOf = new Date().toISOString();
  return {
    version: CITY_VERSION,
    available: true,
    asOf,
    source: {
      roster: '.starnet-workspace/agent.roster.json',
      save: '.starnet-workspace/agent.save.json',
      factions: '.gev/agents/factions.json',
      teams: '.gev/agents/integration-army.json',
      units: '.gev/agents/country-army.json',
      runs: '.starnet-workspace/runs.jsonl',
      deliverables: '.gev/starnet/city-runs/index.json',
      dossier: 'docs/ATLAS-STARNET-DOSSIER.txt',
      roadmap: 'data/starnet/roadmap.json',
      activities: '.gev/starnet/activities.json',
      note:
        'Un étage par pays, chaque étage est un bataillon de salles ; les pages du document sont lues dans le dossier réel ; les étages commerciaux et de service n’existent que si un agent a proposé quoi inventer, où et comment et si le propriétaire a approuvé ; une valeur absente reste null.',
    },
    layout: {
      roomW: ROOM_W,
      roomH: ROOM_H,
      gap: ROOM_GAP,
      pad: ROOM_PAD,
      autoBatch: AUTO_COUNTRY_BATCH,
    },
    buildings,
    floors: allFloors.map(floorSummary),
    batch,
    totals: {
      buildings: buildings.length,
      floors: allFloors.length,
      rooms,
      cells: rooms,
      countries: countryFloors.length,
      support: supportFloors.length,
      agents: totalAgents,
      harnessAgents,
      saveRows: savedRows.length,
      hero: hero ? 1 : 0,
      offices: countryFloors.length,
      meetings: allFloors.reduce(
        (total, floor) =>
          total + (floor.rooms || []).filter((room) => room.kind === 'meeting').length,
        0,
      ),
      restRooms: allFloors.reduce(
        (total, floor) =>
          total + (floor.rooms || []).filter((room) => room.kind === 'rest').length,
        0,
      ),
      trainingRooms: allFloors.reduce(
        (total, floor) =>
          total + (floor.rooms || []).filter((room) => room.kind === 'training').length,
        0,
      ),
      mlmcpRooms: 0,
      corridors: 0,
      facilities: 0,
      forums: 0,
      jarvisHelpersActive: jarvisTotals.active,
      jarvisCells: jarvisTotals.cellsWithHands,
      orchestrators: countryFloors.filter((floor) => floor.orchestrator?.id).length,
      orchestratorFloors: countryFloors.length,
      orchestratorsBusy: countryFloors.filter((floor) => floor.orchestrator?.busy).length,
      orchestratorsWorking: countryFloors.filter(
        (floor) => floor.orchestrator?.status === 'working' || floor.status === 'working',
      ).length,
      ultronAwake: awake,
      runs: totalRuns,
      runsDone: totalRunsDone,
      tasksDone: totalTasks,
      deliverables: deliverables.length,
      ratings,
      xpApproved,
      maxAgentLevel: levels.length ? Math.max(...levels) : null,
      averageAgentLevel: levels.length
        ? Math.round((levels.reduce((total, level) => total + level, 0) / levels.length) * 100) / 100
        : null,
      maxWorkLevel: countryFloors.length
        ? Math.max(...countryFloors.map((floor) => floor.production.workLevel))
        : null,
      pages: documentBuilding.dossier?.pages ?? 0,
      volumes: documentBuilding.floors.length,
      commerceActivities: commerceFloors.reduce(
        (total, floor) => total + floor.rooms.length,
        0,
      ),
      commerceProposals: commerceProposals.total,
      commerceApproved: commerceProposals.approved.length,
      commercePending: commerceProposals.pending.length,
      sectors: serviceFloors.length,
      serviceActivities: serviceFloors.reduce(
        (total, floor) => total + floor.rooms.length,
        0,
      ),
      serviceProposals: serviceProposals.total,
      serviceApproved: serviceProposals.approved.length,
      servicePending: serviceProposals.pending.length,
      skills: skillsCount,
      mcpServers: mcp.servers,
      mcpRecipes: mcp.recipes,
    },
    cores: {
      jarvis: {
        active: jarvisTotals.active,
        done: jarvisTotals.done,
        failed: jarvisTotals.failed,
        decisions: jarvisTotals.decisions,
        cellsWithHands: jarvisTotals.cellsWithHands,
        threads: jarvisTotals.threads,
      },
      ultron: {
        cells: countryFloors.length,
        present: countryFloors.filter((floor) => floor.orchestrator?.id).length,
        awake,
        dormant: countryFloors.length - awake,
        busy: countryFloors.filter((floor) => floor.orchestrator?.busy).length,
        working: countryFloors.filter(
          (floor) => floor.orchestrator?.status === 'working' || floor.status === 'working',
        ).length,
        situations: countryFloors.filter((floor) => floor.status === 'situation').length,
      },
    },
    hero,
    top,
    recent: {
      runs: recentRuns,
      deliverables: recentDeliverables,
    },
    note:
      'Un étage par pays ; un bataillon = son orchestrateur, ses équipes et son unité. Le bâtiment document suit les 114 pages réelles du dossier, le commerce reste un scénario explicite, les services sont un catalogue à créer. L’automatique traite dix pays par lot ; le propriétaire peut déclencher un pays hors lot. Aucun chiffre n’est inventé.',
  };
}

/** Snapshot cached for a few seconds: the page polls, the files do not change that fast. */
export function citySnapshot(options = {}) {
  const root = options.root || process.cwd();
  if (cache && Date.now() - cache.at < CACHE_MS && cache.root === root) return cache.value;
  const value = buildCity(options);
  cache = { at: Date.now(), root, value };
  return value;
}

export function clearCityCache() {
  cache = null;
}

function matchCell(city, question) {
  const raw = String(question || '');
  const needle = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  return (
    city.cells.find((cell) => {
      const code = String(cell.code || '');
      // Un code de cellule est en majuscules (« AU », « ET », « FR »). Sans
      // cette règle, le mot français « et » désignerait l’Éthiopie.
      const codePattern = new RegExp(
        `(^|[^A-Za-z0-9])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`,
      );
      const name = String(cell.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return codePattern.test(raw) || (name.length > 2 && needle.includes(name));
    }) || null
  );
}

/**
 * JARVIS de la cité : une réponse déterministe sur les seules mesures du
 * snapshot. Il refuse ce qu'il ne mesure pas.
 */
function allCityFloors(city) {
  return (city.buildings || []).flatMap((building) =>
    (building.floors || []).map((floor) => ({ ...floor, buildingId: building.id, buildingLabel: building.label })),
  );
}

function findCountryFloor(city, question) {
  const raw = String(question || '');
  const needle = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  const countryBuilding = (city.buildings || []).find((building) => building.id === 'pays');
  return (
    (countryBuilding?.floors || []).find((floor) => {
      const code = String(floor.code || '');
      const codePattern = new RegExp(
        `(^|[^A-Za-z0-9])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`,
      );
      const name = String(floor.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return codePattern.test(raw) || (name.length > 2 && needle.includes(name));
    }) || null
  );
}

function findRoom(city, question) {
  const needle = String(question || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  for (const floor of allCityFloors(city)) {
    for (const room of floor.rooms || []) {
      const label = String(room.label || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (label.length > 3 && needle.includes(label)) return { floor, room };
    }
  }
  return null;
}

/**
 * JARVIS de la cité : une réponse déterministe sur les seules mesures du
 * snapshot. Il refuse ce qu'il ne mesure pas.
 */
export function answerCity(question, city) {
  const q = String(question || '').trim();
  const lower = q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const source = [
    'services/starnet/core/city.js',
    'agent.roster.json',
    'agent.save.json',
    'runs.jsonl',
    '.gev/agents/factions.json',
    '.gev/starnet/city-runs/index.json',
    '.gev/starnet/activities.json',
    'docs/ATLAS-STARNET-DOSSIER.txt',
    'data/starnet/roadmap.json',
  ];
  if (!q) {
    return {
      answer:
        'Pose une question sur les bâtiments, les étages pays, le document de 114 pages, le lot automatique de cinq pays, JARVIS, ULTRON ou la production.',
      sources: source,
    };
  }
  if (/(lot|batch|paquet|cinq|dix|10 pays|iphone|install)/.test(lower)) {
    const batch = city.batch || {};
    return {
      answer: `Lot automatique : ${batch.autoLimit ?? 10} pays par passage. En cours : ${(batch.running || []).join(', ') || 'aucun'}. Prochain lot : ${(batch.next || []).join(', ') || 'aucun'}. Déclenchés par le propriétaire : ${(batch.manual || []).join(', ') || 'aucun'}. File restante : ${batch.queued ?? '—'}. Un déclenchement manuel passe devant le lot.`,
      sources: source,
    };
  }
  if (/(document|dossier|volume|page|114)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'document');
    const volumes = (building?.floors || [])
      .map((floor) => `${floor.label} ${floor.name} (${floor.pages} p.)`)
      .join(' · ');
    return {
      answer: `Document mère : ${city.totals?.pages ?? '—'} pages sur ${city.totals?.volumes ?? '—'} volumes. ${volumes || 'Dossier illisible.'} Chaque page est lue dans docs/ATLAS-STARNET-DOSSIER.txt, sans résumé inventé.`,
      sources: source,
    };
  }
  if (/(commerce|commercial|exploitation|marque|boutique en ligne)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'commerce');
    const rows = (building?.floors || [])
      .map(
        (floor) =>
          `${floor.name} : ${floor.rooms.length} salle(s), run ${floor.proposal?.sourceRunId || 'non tracé'}`,
      )
      .join(' · ');
    return {
      answer: `Exploitation commerciale : ${building?.totals?.floors ?? 0} étage(s) construit(s) sur ${building?.proposals?.total ?? 0} proposition(s), ${building?.proposals?.pending ?? 0} en attente d’approbation. ${rows || 'Aucun étage : la Cité n’invente ni activité ni revenu.'} ${building?.note || ''}`,
      sources: source,
    };
  }
  if (/(service|prescripteur|secteur|catalogue)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'services');
    const rows = (building?.floors || [])
      .map((floor) => `${floor.name} : ${floor.rooms.length} salle(s)`)
      .join(' · ');
    return {
      answer: `Services & boutiques : ${building?.totals?.floors ?? 0} étage(s) construit(s) sur ${building?.proposals?.total ?? 0} proposition(s), ${building?.proposals?.pending ?? 0} en attente d’approbation. ${rows || 'Aucun étage : les agents n’ont pas encore proposé quoi inventer, où et comment.'} ${building?.note || ''}`,
      sources: source,
    };
  }
  if (/(immeuble|batiment|building|etage|floor|tour)/.test(lower)) {
    const rows = (city.buildings || [])
      .map(
        (building) =>
          `${building.label} (${building.floors.length} étage(s), ${building.totals?.rooms ?? 0} salle(s))`,
      )
      .join(' · ');
    return {
      answer: `${city.totals?.buildings ?? '—'} bâtiments · ${city.totals?.floors ?? '—'} étages · ${city.totals?.rooms ?? '—'} salles. ${rows}.`,
      sources: source,
    };
  }
  if (/(harness|station|installe|corps|physique)/.test(lower)) {
    return {
      answer: `Station physique : ${city.totals.harnessAgents ?? '—'} agent(s) chargé(s) sur ${city.totals.agents} au roster · ${city.totals.countries} étages pays · ${city.totals.rooms} salles. Le harness ne spawne que les corps installés ; le donjon et le roster gardent tous les agents.`,
      sources: source,
    };
  }
  if (/(jarvis)/.test(lower)) {
    const jarvis = city.cores.jarvis;
    return {
      answer: `${jarvis.active} main(s) JARVIS active(s) dans ${jarvis.cellsWithHands} étage(s) pays · ${jarvis.done} faite(s) · ${jarvis.failed} échec(s) · ${jarvis.decisions} décision(s) · ${jarvis.threads} fil(s) de concertation.`,
      sources: source,
    };
  }
  if (/(ultron|orchestrateur|orchestrateur d.?etage)/.test(lower)) {
    const ultron = city.cores.ultron;
    return {
      answer: `${ultron.present ?? ultron.cells} étage(s) pays ont un orchestrateur présent (le chef de bataillon, aussi appelé Ultron) sur ${ultron.cells} · ${ultron.working ?? 0} en travail · ${ultron.busy} en mission · ${ultron.awake} réveillé(s) · ${ultron.dormant} jamais réveillé(s) · ${ultron.situations} en situation.`,
      sources: source,
    };
  }
  if (/(niveau|level|xp|monte)/.test(lower)) {
    const top = city.top.filter((cell) => cell.workLevel > 1).slice(0, 5);
    return {
      answer: `Niveau de cellule = 1 + livrables mesurés. ${city.totals.deliverables} livrable(s) mesuré(s) · niveau max ${city.totals.maxWorkLevel ?? '—'} · XP approuvé ${city.totals.xpApproved} · niveau d’agent max ${city.totals.maxAgentLevel ?? '—'}. L’XP vient du registre de croissance : il n’est crédité que sur un volume réellement produit (fiches écrites, enrichies, juridictions lues, recette apprise). ${top.length ? `En tête : ${top.map((cell) => `${cell.code} niveau ${cell.workLevel}`).join(', ')}.` : 'Aucune cellule n’a encore de livrable.'}`,
      sources: source,
    };
  }
  if (/(production|produit|travail|run|livrable)/.test(lower)) {
    const top = city.top.slice(0, 5);
    return {
      answer: `${city.totals.runs} run(s) enregistré(s), ${city.totals.runsDone} terminé(s), ${city.totals.tasksDone} tâche(s) mesurée(s), ${city.totals.deliverables} livrable(s). ${top.length ? `Pays en tête : ${top.map((cell) => `${cell.code} (${cell.measured})`).join(', ')}.` : ''}`,
      sources: source,
    };
  }
  if (/(cellule|salle|bureau|equipe|role|donjon)/.test(lower)) {
    const country = findCountryFloor(city, q);
    if (country) {
      return {
        answer: `${country.label} · ${country.name} (${country.code}) · ${country.statusLabel} · ${country.agents} agent(s) · ${country.rolesOk}/${country.rolesTotal} rôle(s) répondus · ${country.rooms.length} salle(s) · orchestrateur ${country.orchestrator?.name || 'absent'}${country.orchestrator ? ` (${country.orchestrator.status})` : ''} · JARVIS ${country.jarvis?.active ?? 0} main(s) · ${country.production.measured} travail(x) mesuré(s) · niveau ${country.production.workLevel}.`,
        sources: source,
      };
    }
    const found = findRoom(city, q);
    if (found) {
      const { floor, room } = found;
      return {
        answer: `${room.label} · ${floor.buildingLabel} · ${floor.label} ${floor.name} · ${room.statusLabel}${room.agentName ? ` · ${room.agentName}` : ''}${room.lastResult ? ` · ${room.lastResult}` : ''}${room.lastError ? ` · erreur : ${room.lastError}` : ''}.`,
        sources: source,
      };
    }
    return {
      answer:
        'Chaque étage pays est un bataillon de salles : poste de commandement, neuf équipes, unité d’acquisition, concertation et annexe JARVIS. Nomme un pays ou une salle pour son état mesuré.',
      sources: source,
    };
  }
  const country = findCountryFloor(city, q);
  if (country) {
    return {
      answer: `${country.label} · ${country.name} · ${country.statusLabel} · ${country.agents} agent(s) · ${country.rooms.length} salle(s) · ${country.production.measured} travail(x) mesuré(s).`,
      sources: source,
    };
  }
  return {
    answer: `${city.totals.buildings} bâtiments · ${city.totals.floors} étages · ${city.totals.rooms} salles · ${city.totals.countries} pays · ${city.totals.pages} pages · ${city.totals.agents} agents au roster · ${city.totals.harnessAgents} corps chargés · ${city.totals.deliverables} livrable(s). Pose une question sur un pays, une salle, le document, le commerce, les services ou le lot automatique.`,
    sources: source,
  };
}


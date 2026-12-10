/**
 * Les cellules lues dans les fichiers reels.
 *
 * Statut d'une faction, ligne d'agent, placement, salle d'un role et livrables :
 * ce que la tour montre vient d'ici, jamais d'une valeur inventee.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { join } from 'node:path';

import { cellIdOf } from '../../../shared/cells.js';

import { ROLE_LABELS, codeOf, finite, iso, kindOf, levelForXp, readJson, roleOf, text } from './base.js';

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

export function cellStatus(faction) {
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

export function statusLabel(status) {
  return {
    working: 'en mission',
    situation: 'porte scellée',
    done: 'cellule complète',
    idle: 'en veille',
    never: 'jamais réveillée',
    ready: 'prête',
  }[status] || status || 'inconnu';
}

export function agentRow(rosterRow, savedRow, context) {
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
export function placementOf(agent, cellId) {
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

export function roomFor(agent, label, kind = 'role') {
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

export function readDeliverables(root) {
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

export function buildAgentsByCell(rosterRows, savedById) {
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

export function cellName(cellId, faction, team) {
  if (cellId === 'nuit') return 'Quart de nuit';
  if (cellId === 'integration-forge') return 'FORGE';
  if (team?.name) return team.name;
  if (faction?.name) return faction.name;
  return codeOf(cellId);
}

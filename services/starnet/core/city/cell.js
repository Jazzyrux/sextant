/**
 * Une cellule complete : ses agents, ses roles, son unite, son equipe.
 *
 * L'objet le plus gros du module d'origine ; il ne lit plus aucun fichier
 * lui-meme, il recoit le contexte deja lu.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { CITY_MAX_DELIVERABLES, codeOf, finite, isCountryCell, iso, text } from './base.js';

import { agentRow, cellName, cellStatus, placementOf, roomFor, statusLabel } from './cells.js';

export function buildCell({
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

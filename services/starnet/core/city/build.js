/**
 * La construction de la ville.
 *
 * Le lot de pays, les totaux, le resume d'etage et l'objet `buildCity` qui
 * assemble tout.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { join } from 'node:path';

import { CITY_VERSION, codeOf, finite, isCountryCell, iso, readJson, readJsonl, text } from './base.js';

import { threadFor } from './geometry.js';

import { agentRow, buildAgentsByCell, cellStatus, readDeliverables, statusLabel } from './cells.js';

import { buildCell } from './cell.js';

import { AUTO_COUNTRY_BATCH, BUILDING_META, ROOM_GAP, ROOM_H, ROOM_PAD, ROOM_W, countDirs, readMcpMetrics } from './layout.js';

import { buildCountryFloor, buildDocumentBuilding } from './country.js';

import { activityNote, buildActivityFloors, proposalSummary, readActivityProposals } from './activity.js';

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

export function buildCity({
  root = process.cwd(),
  workspace = process.env.STARNET_WORKSPACE || join(root, '.starnet-workspace'),
} = {}) {
  const roster = readJson(join(workspace, 'agent.roster.json'), null);
  const save = readJson(join(workspace, 'agent.save.json'), null);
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
      cells: [],
      batch: null,
      cores: null,
      recent: [],
      top: [],
      blockers: [
        {
          count: rosterRows.length,
          source: '.starnet-workspace/agent.roster.json',
          reason:
            '0 agent lu : fichier absent ou illisible ; la cité et la production ne peuvent pas être construites.',
        },
      ],
      note: 'Aucun roster StarNet lisible : la cité ne peut pas être construite.',
    };
  }
  const savedById = new Map(savedRows.map((row) => [String(row.id || ''), row]));
  const factionsState = readJson(join(root, '.gev', 'agents', 'factions.json'), null);
  const teamsState = readJson(join(root, '.gev', 'agents', 'integration-army.json'), null);
  const unitsState = readJson(join(root, '.gev', 'agents', 'country-army.json'), null);
  const stewardState = readJson(join(root, '.gev', 'steward', 'state.json'), null);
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

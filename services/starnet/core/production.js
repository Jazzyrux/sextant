/**
 * Tableau de bord de production StarNet — global et par étage.
 *
 * Il ne produit aucun chiffre : il agrège les mesures déjà présentes dans le
 * snapshot de la cité (`citySnapshot`). Une valeur absente reste null ; l'UI
 * affiche « — » et ne la remplace jamais par zéro.
 */

import { citySnapshot } from './city.js';

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sumKnown(rows, pick) {
  let total = null;
  for (const row of rows) {
    const value = numeric(pick(row));
    if (value === null) continue;
    total = (total ?? 0) + value;
  }
  return total;
}

function ratio(part, whole) {
  const numerator = numeric(part);
  const denominator = numeric(whole);
  if (numerator === null || denominator === null || denominator <= 0) return null;
  return numerator / denominator;
}

function isoMax(rows, pick) {
  let best = null;
  for (const row of rows) {
    const value = pick(row);
    if (!value) continue;
    const time = Date.parse(String(value));
    if (!Number.isFinite(time)) continue;
    if (!best || time > best.time) best = { value: String(value), time };
  }
  return best?.value || null;
}

function productionOf(floor) {
  const production = floor?.production && typeof floor.production === 'object'
    ? floor.production
    : {};
  return {
    runs: numeric(production.runs),
    runsDone: numeric(production.runsDone),
    runsFailed: numeric(production.runsFailed),
    tasksDone: numeric(production.tasksDone),
    deliverables: numeric(production.deliverables),
    fiches: numeric(production.fiches),
    enriched: numeric(production.enriched),
    pending: numeric(production.pending),
    measured: numeric(production.measured),
    workLevel: numeric(production.workLevel),
    ratings: numeric(production.ratings),
    xpApproved: numeric(production.xpApproved),
    maxAgentLevel: numeric(production.maxAgentLevel),
    averageAgentLevel: numeric(production.averageAgentLevel),
  };
}

/**
 * Le modèle du dashboard. `city` permet de tester sans relire le disque.
 */
export function productionDashboard({ root = process.cwd(), city = null } = {}) {
  const snapshot = city || citySnapshot({ root });
  const buildings = Array.isArray(snapshot.buildings) ? snapshot.buildings : [];
  const allFloors = buildings.flatMap((building) =>
    (Array.isArray(building.floors) ? building.floors : []).map((floor) => ({
      ...floor,
      buildingId: building.id,
      buildingLabel: building.label,
    })),
  );

  const floors = allFloors.map((floor) => {
    const production = productionOf(floor);
    return {
      id: floor.id,
      building: floor.buildingId || floor.building,
      buildingLabel: floor.buildingLabel || null,
      index: numeric(floor.index),
      code: floor.code || null,
      flag: floor.flag || null,
      label: floor.label || null,
      name: floor.name || null,
      kind: floor.kind || null,
      status: floor.status || null,
      statusLabel: floor.statusLabel || null,
      agents: numeric(floor.agents),
      rooms: Array.isArray(floor.rooms) ? floor.rooms.length : null,
      rolesOk: numeric(floor.rolesOk),
      rolesTotal: numeric(floor.rolesTotal),
      progress: numeric(floor.progress),
      orchestrator: floor.orchestrator || null,
      orchestratorPresent: Boolean(floor.orchestrator?.id),
      agentsPlaced: numeric(floor.agentsPlaced),
      lastRunAt: floor.lastRunAt || null,
      missing: Array.isArray(floor.missing) ? floor.missing : [],
      pages: numeric(floor.pages),
      production,
      enrichmentRate: ratio(production.enriched, production.fiches),
      pendingRate: ratio(production.pending, production.fiches),
      batch: floor.batch || null,
    };
  });

  const produced = floors
    .filter((floor) => (floor.production.measured || 0) > 0)
    .sort(
      (left, right) =>
        (right.production.measured || 0) - (left.production.measured || 0) ||
        (left.index || 0) - (right.index || 0),
    );
  const rankByFloor = new Map(produced.map((floor, index) => [floor.id, index + 1]));
  for (const floor of floors) floor.rank = rankByFloor.get(floor.id) || null;

  const countryFloors = floors.filter((floor) => floor.building === 'pays');
  const fiches = sumKnown(countryFloors, (floor) => floor.production.fiches);
  const orchestrators = countryFloors.filter((floor) => floor.orchestratorPresent).length;
  const orchestratorsWorking = countryFloors.filter(
    (floor) => floor.orchestrator?.status === 'working' || floor.status === 'working',
  ).length;
  const enriched = sumKnown(countryFloors, (floor) => floor.production.enriched);
  const pending = sumKnown(countryFloors, (floor) => floor.production.pending);
  const measured = sumKnown(floors, (floor) => floor.production.measured);
  const runsFailed = sumKnown(floors, (floor) => floor.production.runsFailed);
  const totals = snapshot.totals && typeof snapshot.totals === 'object' ? snapshot.totals : {};

  const buildingRows = buildings.map((building) => {
    const own = floors.filter((floor) => floor.building === building.id);
    return {
      id: building.id,
      label: building.label,
      floors: own.length,
      rooms: sumKnown(own, (floor) => floor.rooms),
      agents: sumKnown(own, (floor) => floor.agents),
      fiches: sumKnown(own, (floor) => floor.production.fiches),
      enriched: sumKnown(own, (floor) => floor.production.enriched),
      pending: sumKnown(own, (floor) => floor.production.pending),
      runs: sumKnown(own, (floor) => floor.production.runs),
      runsDone: sumKnown(own, (floor) => floor.production.runsDone),
      runsFailed: sumKnown(own, (floor) => floor.production.runsFailed),
      deliverables: sumKnown(own, (floor) => floor.production.deliverables),
      measured: sumKnown(own, (floor) => floor.production.measured),
      working: own.filter((floor) => floor.status === 'working').length,
      situation: own.filter((floor) => floor.status === 'situation').length,
      idle: own.filter((floor) => floor.status === 'idle').length,
    };
  });

  return {
    version: 1,
    available: snapshot.available !== false,
    asOf: snapshot.asOf || null,
    generatedAt: new Date().toISOString(),
    source: {
      city: 'services/starnet/core/city.js',
      note:
        'Agrégat des mesures du snapshot de la cité. Une valeur non mesurée reste null ; aucun chiffre n’est estimé.',
    },
    totals: {
      countries: numeric(totals.countries),
      floors: numeric(totals.floors) ?? floors.length,
      rooms: numeric(totals.rooms),
      agents: numeric(totals.agents),
      harnessAgents: numeric(totals.harnessAgents),
      fiches,
      enriched,
      pending,
      enrichmentRate: ratio(enriched, fiches),
      pendingRate: ratio(pending, fiches),
      runs: numeric(totals.runs),
      runsDone: numeric(totals.runsDone),
      runsFailed,
      tasksDone: numeric(totals.tasksDone),
      deliverables: numeric(totals.deliverables),
      measured,
      maxWorkLevel: numeric(totals.maxWorkLevel),
      maxAgentLevel: numeric(totals.maxAgentLevel),
      orchestrators,
      orchestratorFloors: countryFloors.length,
      orchestratorsWorking,
      activeFloors: countryFloors.filter(
        (floor) =>
          (floor.production.measured || 0) > 0 ||
          (floor.production.fiches || 0) > 0 ||
          (floor.production.runs || 0) > 0,
      ).length,
      working: floors.filter((floor) => floor.status === 'working').length,
      situation: floors.filter((floor) => floor.status === 'situation').length,
      idle: floors.filter((floor) => floor.status === 'idle').length,
      lastRunAt: isoMax(floors, (floor) => floor.lastRunAt),
    },
    buildings: buildingRows,
    floors,
    top: produced.slice(0, 12),
    blockers: Array.isArray(snapshot.blockers) ? snapshot.blockers : [],
    note: snapshot.note || null,
  };
}

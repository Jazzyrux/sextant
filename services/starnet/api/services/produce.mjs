/**
 * Production d'une cellule — couche 3 : valider, vérifier le roster, lancer un
 * run borné et n'accepter que si un nouveau livrable est tracé. Aucun objet
 * HTTP : des faits et des refus typés que le contrôleur traduit en codes.
 */

import {
  receiptForRun,
  readRoster,
  runProductionAgent,
} from '../repositories/production.mjs';

export class ProduceInvalidAgent extends Error {
  constructor() {
    super('agentId invalide.');
  }
}

export class ProduceInvalidModel extends Error {
  constructor() {
    super('modèle invalide.');
  }
}

export class ProduceRosterUnreadable extends Error {
  constructor() {
    super('Roster StarNet illisible : impossible de produire.');
  }
}

export class ProduceUnknownAgent extends Error {
  constructor(agentId) {
    super(`Agent ${agentId} absent du roster StarNet.`);
    this.agentId = agentId;
  }
}

export class ProduceConflict extends Error {
  constructor(agentId) {
    super('Une production est déjà en cours sur cette station.');
    this.agentId = agentId;
  }
}

export class ProduceFailed extends Error {
  constructor(result) {
    super('Le run est terminé sans nouveau livrable tracé.');
    this.result = result;
  }
}

const produceInFlight = new Set();

function resolveModel(body) {
  return String(
    body?.model ||
      process.env.FREEBUFF_MODEL ||
      (process.env.FREEBUFF_API_KEY
        ? 'deepseek-v4.1-flash'
        : process.env.GEV_AI_MODEL) ||
      'nvidia/nemotron-3-ultra-550b-a55b',
  ).trim();
}

export async function produceCell(body, mandate = null) {
  const agentId = String(body?.agentId || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(agentId))
    throw new ProduceInvalidAgent();
  const model = resolveModel(body);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/\\-]{0,119}$/.test(model))
    throw new ProduceInvalidModel();
  if (produceInFlight.size) throw new ProduceConflict([...produceInFlight][0]);
  const roster = readRoster();
  if (!roster) throw new ProduceRosterUnreadable();
  const row = (Array.isArray(roster?.agents) ? roster.agents : []).find(
    (agent) => String(agent?.agentId || '') === agentId,
  );
  if (!row) throw new ProduceUnknownAgent(agentId);
  produceInFlight.add(agentId);
  const startedAt = Date.now();
  try {
    const result = await runProductionAgent({ agentId, model, mandate });
    const deliverable = receiptForRun(result.ticket,agentId,mandate);
    if (!result.ok || !deliverable)
      throw new ProduceFailed({
        ...result,
        model,
        ms: Date.now() - startedAt,
      });
    const { clearCityCache } = await import('../../core/city.js');
    clearCityCache();
    return {
      agentId,
      name: row.name || agentId,
      model,
      deliverable,
      run: { code: result.code ?? 0, ms: Date.now() - startedAt },
      stdout: result.stdout,
      stderr: result.stderr,
    };
  } finally {
    produceInFlight.delete(agentId);
  }
}

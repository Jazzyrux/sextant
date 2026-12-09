/**
 * Notation d'un livrable — couche 3 : lire l'époque du save, transmettre le
 * verdict au ledger du harness, vider le cache de la ville. Rend un statut
 * observé et un corps ; aucune écriture de réponse.
 */

import { postRating } from '../repositories/harness.mjs';
import { readAgentEpoch } from '../repositories/production.mjs';

export class RatingInputError extends Error {}

export class HarnessUnavailable extends Error {
  constructor(detail) {
    super('Le harness StarNet ne répond pas au verdict.');
    this.detail = String(detail?.message || detail).slice(0, 240);
  }
}

function readVerdict(body) {
  const runId = String(body?.runId || '').trim();
  const verdict = String(body?.verdict || 'great').trim();
  if (!runId) throw new RatingInputError('runId requis.');
  if (!['great', 'ok', 'miss'].includes(verdict))
    throw new RatingInputError('verdict inconnu.');
  return { runId, verdict };
}

export async function rateDeliverable(body) {
  const { runId, verdict } = readVerdict(body);
  const epoch = readAgentEpoch();
  try {
    const result = await postRating({ runId, verdict, epoch });
    if (result.ok) {
      const { clearCityCache } = await import('../../core/city.js');
      clearCityCache();
    }
    return { status: result.status, body: result.body };
  } catch (error) {
    throw new HarnessUnavailable(error);
  }
}

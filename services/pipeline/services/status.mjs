/* Couche 3 — cas d'usage de l'état du pipeline. */

import { STARNET_URL, WORKER } from '../config.mjs';
import { readLog, readWorkerState } from '../repositories/logs.mjs';
import { askStarNet } from '../repositories/upstream.mjs';

export async function pipelineStatus() {
  let catalog = null;
  let starnetError = null;
  try {
    catalog = await askStarNet('/api/macro/datasets/status', {
      timeoutMs: 20_000,
    });
  } catch (error) {
    starnetError = String(error?.message || error).slice(0, 300);
  }
  return {
    service: 'pipeline',
    generatedAt: new Date().toISOString(),
    starnet: {
      url: STARNET_URL,
      reachable: !starnetError,
      error: starnetError,
    },
    catalog,
    worker: { enabled: WORKER, ...readWorkerState() },
    log: readLog(1),
  };
}

export function pipelineLog(lines) {
  return { log: readLog(lines) };
}

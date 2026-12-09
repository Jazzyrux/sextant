/* Couche 3 — cas d'usage du catalogue de jeux de données StarNet. */

import { askStarNet } from '../repositories/upstream.mjs';

export function datasetsPage({ limit = 25, status = '' } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (status) query.set('status', status);
  return askStarNet(`/api/macro/datasets/list?${query}`, {
    timeoutMs: 20_000,
  });
}

export function scanDatasets(pages) {
  return askStarNet(`/api/macro/datasets/scan?pages=${pages}`, {
    method: 'POST',
    body: '{}',
  });
}

export function runDatasets({ limit, force, ids } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (force) query.set('force', '1');
  if (Array.isArray(ids) && ids.length) query.set('ids', ids.join(','));
  return askStarNet(`/api/macro/datasets/run?${query}`, {
    method: 'POST',
    body: '{}',
    timeoutMs: 180_000,
  });
}

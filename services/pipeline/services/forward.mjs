/* Couche 3 — relais des sous-routes macro et businesses vers StarNet. */

import { askStarNet } from '../repositories/upstream.mjs';

export function forwardStarNet(pathname, search) {
  const suffix = pathname.slice('/api/pipeline'.length);
  return askStarNet(`/api${suffix}${search ? `?${search}` : ''}`, {
    timeoutMs: 60_000,
  });
}

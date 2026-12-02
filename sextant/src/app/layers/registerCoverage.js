import { createRegisterCoverageLayer } from '../../layers/registerCoverage/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the world register coverage layer to the application overlay host. */
export function createApplicationRegisterCoverage() {
  return createRegisterCoverageLayer({ overlayHost });
}

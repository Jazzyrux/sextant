import { createGdpLayer } from '../../layers/gdp/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the consolidated GDP layer to the application overlay host. */
export function createApplicationGdp() {
  return createGdpLayer({ overlayHost });
}

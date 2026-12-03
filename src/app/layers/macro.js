import { createMacroLayer } from '../../layers/macro/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the France/China macro data layer to the application overlay host. */
export function createApplicationMacro() {
  return createMacroLayer({ overlayHost });
}

import { createDefibrillatorLayer } from '../../layers/defibrillators/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the consolidated defibrillator layer to the application overlay host. */
export function createApplicationDefibrillators() {
  return createDefibrillatorLayer({ overlayHost });
}

import { createSharedController } from '../aircraft/controller.js';

export function createController({
  flightState,
  services,
  parts,
  layer,
  resolveAsset,
}) {
  const { _abortActiveUpdates } = createSharedController({ flightState });
  return { _abortActiveUpdates };
}

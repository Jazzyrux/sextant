import * as Cesium from 'cesium';
import { createSharedController } from '../aircraft/controller.js';

export function createController({
  flightState,
  services,
  parts,
  layer,
  resolveAsset,
}) {
  const { _abortActiveUpdates } = createSharedController({ flightState });

  function _flightQuery(viewer) {
    const cartographic = viewer?.camera?.positionCartographic;
    return cartographic
      ? {
          latitude: Cesium.Math.toDegrees(cartographic.latitude),
          longitude: Cesium.Math.toDegrees(cartographic.longitude),
        }
      : {};
  }
  return { _abortActiveUpdates, _flightQuery };
}

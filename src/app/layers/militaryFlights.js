import { createMilitaryFlightLayer } from '../../layers/military/index.js';
import { createApplicationAircraftLayer } from './aircraftLayer.js';

/** Construct one military-flight layer using the application scene owners and a supplied source. */
export function createApplicationMilitary({
  surface,
  source,
  militaryRegistry,
  resolveAsset,
}) {
  return createApplicationAircraftLayer({
    createLayer: createMilitaryFlightLayer,
    surface,
    source,
    militaryRegistry,
    resolveAsset,
  });
}

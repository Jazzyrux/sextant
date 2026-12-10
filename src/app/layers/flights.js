import { createCivilFlightLayer } from '../../layers/flights/index.js';
import { createApplicationAircraftLayer } from './aircraftLayer.js';

/** Construct one civil-flight layer using the application scene owners and a supplied source. */
export function createApplicationFlights({
  surface,
  source,
  militaryRegistry,
  resolveAsset,
}) {
  return createApplicationAircraftLayer({
    createLayer: createCivilFlightLayer,
    surface,
    source,
    militaryRegistry,
    resolveAsset,
  });
}

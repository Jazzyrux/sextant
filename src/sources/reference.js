import { createUsgsEarthquakeSource } from '../layers/earthquakes/source.js';
import { createEcccAirQualitySource } from '../layers/airQuality/source.js';
import { createWfigsPerimeterSource } from '../layers/perimeters/source.js';
import { createDroneAirspaceSource } from '../layers/droneAirspace/source.js';
import { createBundledCableSource } from '../layers/submarineCables/bundledSource.js';
import { createAdsbGnssSource } from '../layers/gnss/source.js';
import { createWildlifeSightingsSource } from '../layers/wildlifeSightings/source.js';

/** Construct the existing reference feeds independently of application setup. */
export function createReferenceSources({
  fetchImpl = (...args) => globalThis.fetch(...args),
} = {}) {
  return {
    earthquakes: createUsgsEarthquakeSource({ fetchImpl }),
    'air-quality': createEcccAirQualitySource({ fetchImpl }),
    'fire-perimeters': createWfigsPerimeterSource({ fetchImpl }),
    'drone-airspace': createDroneAirspaceSource({ fetchImpl }),
    'wildlife-sightings': createWildlifeSightingsSource({ fetchImpl }),
    cables: createBundledCableSource({ fetchImpl }),
    'gnss-integrity': createAdsbGnssSource({ fetchImpl }),
  };
}

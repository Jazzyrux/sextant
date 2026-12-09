/**
 * Façade du proxy météo NOAA. Elle assemble le service et la route, puis
 * réexporte les fonctions pures que les autres modules utilisent.
 */
import { createWeatherService } from './weather/service.js';
import { createWeatherHandler } from './weather/handler.js';

export { parseWeatherCapabilities } from './weather/metadata.js';
export { weatherImageBbox, weatherTileBounds } from './weather/units.js';

/** Fixed NOAA observed-weather metadata and WMS tiles; no client-supplied destinations. */
export function weatherProxy({
  fetchImpl = fetch,
  now = () => Date.now(),
  timeoutMs = 12_000,
} = {}) {
  const service = createWeatherService({ fetchImpl, now, timeoutMs });
  const handler = createWeatherHandler(service);
  return {
    name: 'weather',
    configureServer({ middlewares }) {
      middlewares.use('/api/weather', handler);
    },
    configurePreviewServer({ middlewares }) {
      middlewares.use('/api/weather', handler);
    },
  };
}

import { createPlacesFinancieresLayer } from '../../layers/placesFinancieres/index.js';

/** Wire the places-financieres layer for this application. */
export function createApplicationPlacesFinancieres(options) {
  return createPlacesFinancieresLayer(options);
}

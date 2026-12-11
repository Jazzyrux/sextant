import { createReservoirsLayer } from '../../layers/reservoirs/index.js';

/** Wire the reservoirs layer for this application. */
export function createApplicationReservoirs(options) {
  return createReservoirsLayer(options);
}

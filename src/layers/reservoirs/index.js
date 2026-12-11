import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche reservoirs — niveaux des réservoirs stratégiques (ICESat-2).
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const RESERVOIRS_LAYER_ID = 'reservoirs';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const RESERVOIRS_ENTRIES = Object.freeze([
  'reservoir-levels',
]);

export function createReservoirsLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'reservoirs',
    name: msg('Réservoirs'),
    icon: 'water_drop',
    source: msg('worldmonitor catalogue'),
    color: '#7fc4ff',
    entries: RESERVOIRS_ENTRIES,
    ...options,
  });
}

import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche pannes — pannes internet et électricité.
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const PANNES_LAYER_ID = 'pannes';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const PANNES_ENTRIES = Object.freeze([
  'outages',
]);

export function createPannesLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'pannes',
    name: msg('Pannes'),
    icon: 'visibility_off',
    source: msg('worldmonitor catalogue'),
    color: '#ff9aa2',
    entries: PANNES_ENTRIES,
    ...options,
  });
}

import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche energie — renouvelables, stockages, pénuries de carburant.
 *
 * Les 3 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const ENERGIE_LAYER_ID = 'energie';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const ENERGIE_ENTRIES = Object.freeze([
  'renewable-installations',
  'storage-facilities',
  'fuel-shortages',
]);

export function createEnergieLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'energie',
    name: msg('Énergie'),
    icon: 'bolt',
    source: msg('worldmonitor catalogue'),
    color: '#ffd166',
    entries: ENERGIE_ENTRIES,
    ...options,
  });
}

import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche matieres-premieres — gisements, mines, usines de traitement, ports de matières premières.
 *
 * Les 4 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const MATIERES_PREMIERES_LAYER_ID = 'matieres-premieres';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const MATIERES_PREMIERES_ENTRIES = Object.freeze([
  'minerals',
  'mining-sites',
  'processing-plants',
  'commodity-ports',
]);

export function createMatieresPremieresLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'matieres-premieres',
    name: msg('Matières premières'),
    icon: 'pentagon',
    source: msg('worldmonitor catalogue'),
    color: '#e0b978',
    entries: MATIERES_PREMIERES_ENTRIES,
    ...options,
  });
}

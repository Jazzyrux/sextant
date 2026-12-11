import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche sante — épidémies et alertes sanitaires.
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const SANTE_LAYER_ID = 'sante';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const SANTE_ENTRIES = Object.freeze([
  'disease-outbreaks',
]);

export function createSanteLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'sante',
    name: msg('Santé'),
    icon: 'pest_control',
    source: msg('worldmonitor catalogue'),
    color: '#a8ffcf',
    entries: SANTE_ENTRIES,
    ...options,
  });
}

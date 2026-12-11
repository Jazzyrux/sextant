import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche pipelines — réseaux de gazoducs et d’oléoducs.
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const PIPELINES_LAYER_ID = 'pipelines';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const PIPELINES_ENTRIES = Object.freeze([
  'pipelines',
]);

export function createPipelinesLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'pipelines',
    name: msg('Pipelines'),
    icon: 'timeline',
    source: msg('worldmonitor catalogue'),
    color: '#b8a1ff',
    entries: PIPELINES_ENTRIES,
    ...options,
  });
}

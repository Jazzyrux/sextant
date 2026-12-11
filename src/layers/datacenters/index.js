import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche datacenters — centres de données et régions cloud.
 *
 * Les 2 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const DATACENTERS_LAYER_ID = 'datacenters';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const DATACENTERS_ENTRIES = Object.freeze([
  'datacenters',
  'cloud-regions',
]);

export function createDatacentersLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'datacenters',
    name: msg('Datacenters'),
    icon: 'view_in_ar',
    source: msg('worldmonitor catalogue'),
    color: '#6fe3d0',
    entries: DATACENTERS_ENTRIES,
    ...options,
  });
}

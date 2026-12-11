import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche cyber — indicateurs de compromission (IOD) et menaces.
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const CYBER_LAYER_ID = 'cyber';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const CYBER_ENTRIES = Object.freeze([
  'cyber-threats',
]);

export function createCyberLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'cyber',
    name: msg('Cyber'),
    icon: 'bug_report',
    source: msg('worldmonitor catalogue'),
    color: '#9ef0ff',
    entries: CYBER_ENTRIES,
    ...options,
  });
}

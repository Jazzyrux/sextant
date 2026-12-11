import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche nucleaire — sites nucléaires, irradiateurs gamma, surveillance de la radioactivité.
 *
 * Les 3 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const NUCLEAIRE_LAYER_ID = 'nucleaire';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const NUCLEAIRE_ENTRIES = Object.freeze([
  'nuclear',
  'irradiators',
  'radiation-watch',
]);

export function createNucleaireLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'nucleaire',
    name: msg('Nucléaire'),
    icon: 'radar',
    source: msg('worldmonitor catalogue'),
    color: '#c0ff8a',
    entries: NUCLEAIRE_ENTRIES,
    ...options,
  });
}

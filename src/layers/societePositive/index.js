import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche societe-positive — faits constructifs et gestes solidaires.
 *
 * Les 2 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const SOCIETE_POSITIVE_LAYER_ID = 'societe-positive';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const SOCIETE_POSITIVE_ENTRIES = Object.freeze([
  'kindness',
  'positive-events',
]);

export function createSocietePositiveLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'societe-positive',
    name: msg('Société positive'),
    icon: 'diversity_3',
    source: msg('worldmonitor catalogue'),
    color: '#7ef0a8',
    entries: SOCIETE_POSITIVE_ENTRIES,
    ...options,
  });
}

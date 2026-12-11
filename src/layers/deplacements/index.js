import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche deplacements — flux de réfugiés et déplacés (UNHCR, IDMC, IOM, Frontex).
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const DEPLACEMENTS_LAYER_ID = 'deplacements';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const DEPLACEMENTS_ENTRIES = Object.freeze([
  'displacement',
]);

export function createDeplacementsLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'deplacements',
    name: msg('Déplacements'),
    icon: 'navigation',
    source: msg('worldmonitor catalogue'),
    color: '#ffb37a',
    entries: DEPLACEMENTS_ENTRIES,
    ...options,
  });
}

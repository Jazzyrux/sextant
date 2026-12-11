import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche investissements — investissements directs du Golfe, 64 projets.
 *
 * Les 1 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const INVESTISSEMENTS_LAYER_ID = 'investissements';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const INVESTISSEMENTS_ENTRIES = Object.freeze([
  'gulf-investments',
]);

export function createInvestissementsLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'investissements',
    name: msg('Investissements'),
    icon: 'sell',
    source: msg('worldmonitor catalogue'),
    color: '#ffd9a0',
    entries: INVESTISSEMENTS_ENTRIES,
    ...options,
  });
}

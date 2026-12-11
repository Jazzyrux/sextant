import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche conflits — zones de conflit, événements armés, manifestations, sanctions, frappes au Moyen-Orient, points chauds.
 *
 * Les 6 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const CONFLITS_LAYER_ID = 'conflits';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const CONFLITS_ENTRIES = Object.freeze([
  'iran-attacks',
  'hotspots',
  'conflicts',
  'ucdp-events',
  'protests',
  'sanctions',
]);

export function createConflitsLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'conflits',
    name: msg('Conflits armés'),
    icon: 'flare',
    source: msg('worldmonitor catalogue'),
    color: '#ff6b5e',
    entries: CONFLITS_ENTRIES,
    ...options,
  });
}

import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche indice-pays — un indice par pays (instabilité, résilience, bien-être) et sa couleur.
 *
 * Les 3 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const INDICE_PAYS_LAYER_ID = 'indice-pays';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const INDICE_PAYS_ENTRIES = Object.freeze([
  'cii-choropleth',
  'resilience-score',
  'happiness',
]);

export function createIndicePaysLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'indice-pays',
    name: msg('Indice pays'),
    icon: 'public',
    source: msg('worldmonitor catalogue'),
    color: '#cfa6ff',
    entries: INDICE_PAYS_ENTRIES,
    ...options,
  });
}

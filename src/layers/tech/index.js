import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche tech — écosystème tech : sièges, accélérateurs, salons, laboratoires IA.
 *
 * Les 5 entrées viennent du catalogue worldmonitor repris au
 * lot 2 ; aucune n'est recopiée ici. Une entrée figée ou sous clé n'est pas
 * lue : la couche affiche « source indisponible » avec sa raison.
 */
export const TECH_LAYER_ID = 'tech';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const TECH_ENTRIES = Object.freeze([
  'startup-hubs',
  'tech-h-qs',
  'accelerators',
  'tech-events',
  'ai-labs',
]);

export function createTechLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'tech',
    name: msg('Tech'),
    icon: 'smart_toy',
    source: msg('worldmonitor catalogue'),
    color: '#8ab6ff',
    entries: TECH_ENTRIES,
    ...options,
  });
}

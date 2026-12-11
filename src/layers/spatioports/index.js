import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche spatioports — un point par spatioport.
 *
 * L'entrée `spaceports` du catalogue répondait sur /api/world/read sans
 * qu'aucune couche ne la dessine. Cette couche est son hôte : elle lit ses
 * points par la route existante, jamais par un second lecteur.
 */
export const SPATIOPORTS_LAYER_ID = 'spatioports';

/** L'entrée amont de cette couche. */
export const SPATIOPORTS_ENTRIES = Object.freeze(['spaceports']);

export function createSpatioportsLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'spatioports',
    // The catalogue already names this subject: one key, thirteen languages.
    name: msg('Spaceports'),
    icon: 'rocket_launch',
    source: msg('worldmonitor catalogue'),
    color: '#ffd79f',
    entries: SPATIOPORTS_ENTRIES,
    ...options,
  });
}

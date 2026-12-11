import { msg } from '../../i18n/marker.js';
import { createCatalogueEntriesLayer } from '../worldFeeds/entries.js';

/**
 * Couche places-financieres — bourses et banques centrales, une fiche par lieu.
 *
 * Les deux entrées viennent du catalogue worldmonitor ; elles n'avaient aucune
 * couche qui les dessine, donc elles répondaient sur /api/world/read sans
 * qu'on puisse les allumer. Cette couche est leur hôte : elle lit leurs points
 * par la route existante, avec le même lecteur et le même cache.
 */
export const PLACES_FINANCIERES_LAYER_ID = 'places-financieres';

/** Les entrées amont de cette couche, dans l'ordre du catalogue. */
export const PLACES_FINANCIERES_ENTRIES = Object.freeze([
  'stock-exchanges',
  'central-banks',
]);

export function createPlacesFinancieresLayer(options = {}) {
  return createCatalogueEntriesLayer({
    id: 'places-financieres',
    name: msg('Places financières'),
    icon: 'account_balance',
    source: msg('worldmonitor catalogue'),
    color: '#9fd3ff',
    entries: PLACES_FINANCIERES_ENTRIES,
    ...options,
  });
}

/** Détroits de Wikidata (Q37901), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const TRADE_ROUTES_ENTRY = wikidataPlacesEntry({
  id: 'trade-routes', label: msg('Trade routes'), category: 'transport',
  unit: 'détroits', classId: 'wd:Q37901',
});

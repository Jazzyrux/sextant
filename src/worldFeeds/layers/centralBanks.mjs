/** Banques centrales de Wikidata (Q66344), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const CENTRAL_BANKS_ENTRY = wikidataPlacesEntry({
  id: 'central-banks', label: msg('Central banks'), category: 'economie',
  unit: 'banques', classId: 'wd:Q66344',
});

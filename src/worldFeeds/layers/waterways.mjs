/** Canaux navigables de Wikidata (Q12284), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const WATERWAYS_ENTRY = wikidataPlacesEntry({
  id: 'waterways', label: msg('Navigable canals'), category: 'transport',
  unit: 'canaux', classId: 'wd:Q12284',
});

/** Incubateurs d'entreprises de Wikidata (Q1132207), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const ACCELERATORS_ENTRY = wikidataPlacesEntry({
  id: 'accelerators', label: msg('Business incubators'), category: 'economie',
  unit: 'incubateurs', classId: 'wd:Q1132207',
});

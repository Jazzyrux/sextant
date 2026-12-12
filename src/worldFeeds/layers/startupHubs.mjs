/** Hubs d'innovation de Wikidata (Q28689074), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const STARTUP_HUBS_ENTRY = wikidataPlacesEntry({
  id: 'startup-hubs', label: msg('Innovation hubs'), category: 'economie',
  unit: 'hubs', classId: 'wd:Q28689074',
});

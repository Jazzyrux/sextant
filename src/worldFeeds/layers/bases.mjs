/** Bases militaires de Wikidata (Q245016), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const BASES_ENTRY = wikidataPlacesEntry({
  id: 'bases', label: msg('Military bases'), category: 'militaire',
  unit: 'bases', classId: 'wd:Q245016',
});

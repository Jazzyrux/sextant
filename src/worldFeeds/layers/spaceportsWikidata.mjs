/** Cosmodromes de Wikidata (Q194188), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const SPACEPORTS_WIKIDATA_ENTRY = wikidataPlacesEntry({
  id: 'spaceports', label: msg('Spaceports'), category: 'infrastructure',
  unit: 'cosmodromes', classId: 'wd:Q194188',
});

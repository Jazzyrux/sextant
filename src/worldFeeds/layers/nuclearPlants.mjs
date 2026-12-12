/** Centrales nucléaires de Wikidata (Q134447), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const NUCLEAR_PLANTS_ENTRY = wikidataPlacesEntry({
  id: 'nuclear', label: msg('Nuclear power plants'), category: 'militaire',
  unit: 'centrales', classId: 'wd:Q134447',
});

/** Centrales nucléaires de Wikidata (Q134447), point publié par `P625`.
 *
 * `nuclear` appartient au Global Power Plant Database du WRI (registre local,
 * filière « Nuclear ») : c'est cette lecture-là qui fait foi sur la carte.
 * Wikidata garde son propre identifiant, pour qu'une entrée ne porte jamais
 * deux lectures sous le même nom.
 */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const NUCLEAR_PLANTS_ENTRY = wikidataPlacesEntry({
  id: 'nuclear-plants', label: msg('Nuclear power plants'), category: 'militaire',
  unit: 'centrales', classId: 'wd:Q134447',
});

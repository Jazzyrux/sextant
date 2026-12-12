/** Centres financiers de Wikidata (Q1345691), point publié par `P625`. */
import { msg } from '../../i18n/marker.js';
import { wikidataPlacesEntry } from './wikidataPlaces.mjs';
export const FINANCIAL_CENTERS_ENTRY = wikidataPlacesEntry({
  id: 'financial-centers', label: msg('Financial centres'), category: 'economie',
  unit: 'centres', classId: 'wd:Q1345691',
});

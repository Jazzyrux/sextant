/**
 * Couche ATLAS « AI Data Centers » : les centres de données de Wikidata.
 *
 * L'entrée `datacenters` du catalogue amont embarque son jeu de données dans
 * le code de la source, sans flux public. Wikidata publie la classe « data
 * center » (Q671224), son point et son pays sous CC0 1.0, sans clé : chaque
 * point est celui que la source écrit, jamais un centre calculé ici.
 *
 * La requête ne publie pas de date de mise à jour : la fiche dit donc
 * « lu le <date ISO> — cette source ne publie pas de date de mise à jour ».
 * Le lecteur est le même que pour les autres lieux Wikidata : une seule
 * analyse de format dans le dépôt.
 */
import { msg } from '../../i18n/marker.js';

const DATA_CENTERS_QUERY = [
  'SELECT ?label ?coord ?note WHERE {',
  '  ?item wdt:P31/wdt:P279* wd:Q671224; wdt:P625 ?coord; rdfs:label ?label.',
  '  FILTER(LANG(?label) = "en")',
  '  OPTIONAL { ?item wdt:P17 ?country. ?country rdfs:label ?note.',
  '    FILTER(LANG(?note) = "en") }',
  '}',
].join('\n');

export const DATA_CENTERS_ENTRY = Object.freeze({
  id: 'datacenters',
  kind: 'layer',
  label: msg('AI Data Centers'),
  category: 'infrastructure',
  provider: 'Wikidata',
  attribution: msg('Source : Wikidata, CC0 1.0'),
  license: 'CC0 1.0 (Wikidata)',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  access: 'live',
  reader: 'wikidata',
  unit: 'centres de données',
  sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(DATA_CENTERS_QUERY)}`,
  // Wikidata answers 403 to an agent that names no contact point.
  userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
  maxBytes: 4_000_000,
  timeoutMs: 90_000,
  cacheMs: 12 * 60 * 60 * 1000,
});

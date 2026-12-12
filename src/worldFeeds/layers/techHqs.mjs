/**
 * Couche ATLAS « Tech HQs » : le siège des sociétés de logiciels de Wikidata.
 *
 * L'entrée `tech-h-qs` du catalogue amont embarque sa liste de sièges dans le
 * code de la source, sans flux public. Wikidata publie la classe « software
 * company » (Q1058914), son siège (P159) et le point de ce siège (P625) sous
 * CC0 1.0, sans clé. La position est celle du siège que la source nomme : elle
 * n'est ni un centre de pays, ni une adresse inventée.
 *
 * La requête ne publie pas de date de mise à jour : la fiche dit donc
 * « lu le <date ISO> — cette source ne publie pas de date de mise à jour ».
 * Le lecteur est le même que pour les autres lieux Wikidata.
 */
import { msg } from '../../i18n/marker.js';

const TECH_HQ_QUERY = [
  'SELECT ?label ?coord ?note WHERE {',
  '  ?item wdt:P31/wdt:P279* wd:Q1058914; wdt:P159 ?hq.',
  '  ?hq wdt:P625 ?coord.',
  '  ?item rdfs:label ?label. FILTER(LANG(?label) = "en")',
  '  OPTIONAL { ?hq wdt:P17 ?country. ?country rdfs:label ?note.',
  '    FILTER(LANG(?note) = "en") }',
  '}',
].join('\n');

export const TECH_HQ_ENTRY = Object.freeze({
  id: 'tech-h-qs',
  kind: 'layer',
  label: msg('Tech HQs'),
  category: 'economie',
  provider: 'Wikidata',
  attribution: msg('Source : Wikidata, CC0 1.0'),
  license: 'CC0 1.0 (Wikidata)',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  access: 'live',
  reader: 'wikidata',
  unit: 'sièges',
  sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(TECH_HQ_QUERY)}`,
  // Wikidata answers 403 to an agent that names no contact point.
  userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
  // 5 583 sièges : la réponse dépasse le plafond par défaut de 2 Mo.
  maxBytes: 12_000_000,
  timeoutMs: 120_000,
  cacheMs: 12 * 60 * 60 * 1000,
});

/**
 * Entrées Wikidata : objets d'une classe, point = `P625` publié (CC0, sans clé).
 *
 * Deux requêtes par couche : les objets géolocalisés (plafonnés au relevé) et
 * le compte de la classe, avec et sans `P625`. La fiche dit donc « X sur Y
 * objets ont des coordonnées », sans confondre plafond de points et total.
 * Aucune date de mise à jour n'est publiée : la fiche dit « lu le <ISO> ».
 */
import { msg } from '../../i18n/marker.js';

function places(classId) {
  return [
    'SELECT ?label ?coord ?note WHERE {',
    `  ?item wdt:P31/wdt:P279* ${classId}; wdt:P625 ?coord.`,
    '  ?item rdfs:label ?label. FILTER(LANG(?label) = "en")',
    '  OPTIONAL { ?item wdt:P17 ?c. ?c rdfs:label ?note. FILTER(LANG(?note) = "en") }',
    '} LIMIT 2000',
  ].join('\n');
}

function tally(classId) {
  return [
    'SELECT (COUNT(DISTINCT ?item) AS ?n) (COUNT(DISTINCT ?c) AS ?g) WHERE {',
    `  ?item wdt:P31/wdt:P279* ${classId}.`,
    '  OPTIONAL { ?item wdt:P625 ?c }',
    '}',
  ].join('\n');
}

const sparql = (query) =>
  `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;

export function wikidataPlacesEntry({ id, label, category, unit, classId }) {
  return Object.freeze({
    id,
    kind: 'layer',
    label: msg(label),
    category,
    provider: 'Wikidata',
    attribution: msg('Source : Wikidata, CC0 1.0'),
    license: 'CC0 1.0 (Wikidata)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    access: 'live',
    reader: 'wikidata-counted',
    unit,
    sourceUrl: sparql(places(classId)),
    pairUrl: sparql(tally(classId)),
    // Wikidata refuse 403 un agent sans point de contact.
    userAgent: 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
    maxBytes: 12_000_000,
    timeoutMs: 120_000,
    cacheMs: 12 * 60 * 60 * 1000,
  });
}

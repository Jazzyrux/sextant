/**
 * Entrées Wikidata : objets d'une classe, point = `P625` publié (CC0, sans clé).
 *
 * Le relevé lit **tous** les objets géolocalisés, page par page : la requête
 * du service s'arrête au bout de 60 s, donc une seule réponse ne rend jamais
 * une classe entière (51 394 canaux, 11 530 bases). Chaque page est triée par
 * objet et avancée par `OFFSET` ; une page plus courte que le pas est la
 * dernière. Le compte de la classe, avec et sans `P625`, vient d'une seconde
 * requête : la fiche dit « X sur Y objets ont des coordonnées ».
 *
 * Aucune date de mise à jour n'est publiée : la fiche dit « lu le <jour> ».
 */
import { msg } from '../../i18n/marker.js';

/** Le pas d'une page : 5 000 lignes, la taille que le service rend en 60 s. */
export const WIKIDATA_PAGE_SIZE = 5000;

function places(classId, { limit = null, after = null } = {}) {
  return [
    'SELECT ?item ?label ?coord ?note WHERE {',
    `  ?item wdt:P31/wdt:P279* ${classId}; wdt:P625 ?coord.`,
    '  ?item rdfs:label ?label. FILTER(LANG(?label) = "en")',
    '  OPTIONAL { ?item wdt:P17 ?c. ?c rdfs:label ?note. FILTER(LANG(?note) = "en") }',
    // La page suivante reprend après le dernier objet lu : un curseur coûte
    // bien moins qu'un OFFSET, que le service abandonne en 60 s.
    ...(after ? [`  FILTER(STR(?item) > "${after}")`] : []),
    '}',
    'ORDER BY ?item',
    ...(limit === null ? [] : [`LIMIT ${limit}`]),
  ].join('\n');
}

function tally(classId) {
  return [
    'SELECT (COUNT(DISTINCT ?item) AS ?n) (COUNT(DISTINCT ?located) AS ?g) WHERE {',
    `  ?item wdt:P31/wdt:P279* ${classId}.`,
    // `?located` porte l'objet, pas la coordonnée : deux coordonnées sur un
    // objet ne comptent qu'une fois, et le compte ne dépasse jamais le total.
    '  OPTIONAL { ?item wdt:P625 ?coord. BIND(?item AS ?located) }',
    '}',
  ].join('\n');
}

const sparql = (query) =>
  `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;

// Le service de requête de Wikidata coupe à 60 s : 51 394 canaux ne passent
// pas. Les pages se lisent donc dans l'index QLever de Wikidata, qui rend la
// même requête entière ; le compte, lui, reste demandé au service de Wikidata.
const QLEVER = 'https://qlever.cs.uni-freiburg.de/api/wikidata';
const PREFIXES = [
  'PREFIX wdt: <http://www.wikidata.org/prop/direct/>',
  'PREFIX wd: <http://www.wikidata.org/entity/>',
  'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>',
].join('\n');
const qlever = (query) => `${QLEVER}?query=${encodeURIComponent(query)}`;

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
    reader: 'wikidata-counted-paged',
    unit,
    // La requête entière, dite pour la fiche ; la lecture avance par page.
    sourceUrl: sparql(places(classId)),
    pairUrl: sparql(tally(classId)),
    pageSize: WIKIDATA_PAGE_SIZE,
    pageUrl: (after, size = WIKIDATA_PAGE_SIZE) =>
      qlever([PREFIXES, places(classId, { limit: size, after })].join('\n')),
    // L'index QLever rend une page en quelques secondes : aucune attente.
    pauseMs: 0,
    pageService: 'QLever — index Wikidata',
    // Une page de 5 000 lignes pèse moins de 1 Mo ; la borne couvre le total.
    // Aucun plafond de points : la classe entière est posée.
    maxPoints: 0,
    maxBytes: 24_000_000,
    timeoutMs: 120_000,
    cacheMs: 12 * 60 * 60 * 1000,
    // Une classe plus longue que ce nombre de pages lève une erreur : elle ne
    // rend jamais un relevé partiel sous le nom de la source.
    maxPages: 1000,
  });
}

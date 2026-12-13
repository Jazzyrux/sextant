/**
 * Lecteur OpenStreetMap par Overpass, une emprise de pays à la fois.
 *
 * Overpass ne rend pas la planète en une requête : on interroge un pays par son
 * emprise, et le pays est pris entier. Chaque objet revient avec sa géométrie
 * (`out geom`) : un chemin donne ses sommets, une relation donne un tronçon par
 * membre. Le lecteur de géométrie commun (`readGeometryObject`) range le tout
 * sans simplifier, sans échantillonner et sans plafond.
 *
 * Mesuré le 2026-12-13 depuis la machine de build : les miroirs publics
 * refusent. Le détail (codes, corps) vit dans `docs/SOURCES-LINEAIRES-OSM.md`.
 * Ce module est le lecteur prévu ; il ne fabrique aucune donnée quand la source
 * ne répond pas, il rend la raison observée.
 */
import { readGeometryObject } from './index.mjs';

/** Les miroirs publics, essayés dans cet ordre. */
export const OVERPASS_ENDPOINTS = Object.freeze([
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
]);

/** L'emprise d'un pays, `[sud, ouest, nord, est]`, et son nom pour la fiche. */
export const COUNTRY_BBOX = Object.freeze({
  FR: Object.freeze({ name: 'France', bbox: Object.freeze([41.3, -5.2, 51.1, 9.6]) }),
  // L'Australie comprend la Tasmanie : l'emprise la couvre.
  AU: Object.freeze({ name: 'Australie', bbox: Object.freeze([-44.0, 112.9, -10.0, 154.0]) }),
});

/** Une famille de objets OSM : la clé, les valeurs, et le type de la couche. */
export const OVERPASS_FAMILIES = Object.freeze({
  canal: Object.freeze({ key: 'waterway', values: ['canal'], kind: 'canal' }),
  river: Object.freeze({ key: 'waterway', values: ['river'], kind: 'river' }),
  rail: Object.freeze({ key: 'railway', values: ['rail'], kind: 'rail' }),
  road: Object.freeze({
    key: 'highway',
    values: ['motorway', 'trunk', 'primary'],
    kind: 'road',
  }),
});

/**
 * La requête d'une famille sur une emprise : chemins et relations, géométrie
 * entière (`out geom`). `bbox` est `[sud, ouest, nord, est]`.
 */
export function countryQuery(family, bbox) {
  const spec = OVERPASS_FAMILIES[family];
  if (!spec) throw new Error(`famille Overpass inconnue : ${family}`);
  const filter = `["${spec.key}"~"^(${spec.values.join('|')})$"]`;
  const box = bbox.join(',');
  return [
    '[out:json][timeout:180]',
    '(',
    `  way${filter}(${box});`,
    `  relation${filter}(${box});`,
    ');',
    'out geom;',
  ].join('\n');
}

/** Le corps d'une réponse d'erreur, borné : la raison se cite, elle ne se devine pas. */
function bodySnippet(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

/**
 * Lit une famille sur un pays entier.
 *
 * Les miroirs sont essayés dans l'ordre ; chacun qui échoue laisse sa raison
 * (code et début de corps). Le premier qui rend des `elements` gagne. Un miroir
 * qui répond 200 sans élément ni erreur est un échec explicite : une base vide
 * n'est pas un pays vide.
 *
 * @param {object} options
 * @param {'canal'|'river'|'rail'|'road'} options.family
 * @param {string} options.country `FR` ou `AU`
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string[]} [options.endpoints]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{features: object[], failures: {endpoint: string, reason: string}[], endpoint: string, query: string}>}
 */
export async function readOverpassCountry({
  family,
  country,
  fetchImpl = (...args) => fetch(...args),
  endpoints = OVERPASS_ENDPOINTS,
  timeoutMs = 240_000,
} = {}) {
  const area = COUNTRY_BBOX[country];
  if (!area) throw new Error(`pays inconnu : ${country}`);
  const query = countryQuery(family, area.bbox);
  const failures = [];
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        failures.push({ endpoint, reason: `HTTP ${response.status} · ${bodySnippet(text)}` });
        continue;
      }
      let document;
      try {
        document = JSON.parse(text);
      } catch {
        failures.push({ endpoint, reason: `corps qui n'est pas du JSON · ${bodySnippet(text)}` });
        continue;
      }
      const elements = Array.isArray(document?.elements) ? document.elements : [];
      if (document?.remark) {
        failures.push({ endpoint, reason: `remark Overpass · ${bodySnippet(document.remark)}` });
        continue;
      }
      if (!elements.length) {
        failures.push({
          endpoint,
          reason: `200 sans élément · base ${document?.osm3s?.timestamp_osm_base ?? 'inconnue'} · ${bodySnippet(text)}`,
        });
        continue;
      }
      const source = `© OpenStreetMap contributors, ODbL 1.0 — Overpass, ${area.name} entier`;
      const features = elements
        .map((element) =>
          readGeometryObject({
            kind: OVERPASS_FAMILIES[family].kind,
            source,
            element,
            id: `${element.type}/${element.id}`,
            title: element?.tags?.name || element?.tags?.ref || `${element.type} ${element.id}`,
            sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
            facts: { osmType: element.type, osmId: element.id, country },
          }),
        )
        .filter((feature) => feature.parts.length > 0);
      return { features, failures, endpoint, query };
    } catch (error) {
      failures.push({
        endpoint,
        reason: error?.name === 'AbortError' ? 'délai dépassé' : String(error?.message || error),
      });
    } finally {
      clearTimeout(timer);
    }
  }
  const error = new Error(
    `Overpass n'a rendu aucune géométrie pour ${family} ${country} : ` +
      failures.map((failure) => `${failure.endpoint} → ${failure.reason}`).join(' | '),
  );
  error.failures = failures;
  throw error;
}

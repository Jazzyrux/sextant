/**
 * Registre des couches et des flux repris du catalogue worldmonitor.
 *
 * Ce fichier ne contient que des faits : identifiant de couche, libellé,
 * catégorie, fournisseur, adresse de la source, attribution, licence de la
 * source, et si une clé est demandée. Aucun code du dépôt amont n'est repris ;
 * la lecture des flux est écrite ici, avec les lecteurs d'ATLAS.
 *
 * Trois états, dits une seule fois :
 * - `live`   : l'entrée a un flux public et un lecteur dans `readers.mjs`.
 * - `key`    : la source refuse la lecture sans clé ; `reason` dit laquelle.
 * - `static` : la source embarque le jeu de données dans son application.
 */
import catalogue from './catalogue.json' with { type: 'json' };

export const CATALOGUE_ORIGIN = catalogue.origin;
export const WORLD_LAYERS = Object.freeze(
  catalogue.layers.map((entry) => Object.freeze(entry)),
);
export const WORLD_FEEDS = Object.freeze(
  catalogue.feeds.map((entry) => Object.freeze(entry)),
);
export const WORLD_ENTRIES = Object.freeze([...WORLD_LAYERS, ...WORLD_FEEDS]);

const BY_ID = new Map(WORLD_ENTRIES.map((entry) => [entry.id, entry]));

/** One catalogue entry, layer or feed, or null. */
export function worldEntry(id) {
  return BY_ID.get(String(id || '')) || null;
}

/** Whether an entry can be read here, without a key. */
export function isReadable(entry) {
  if (entry?.access !== 'live') return false;
  return typeof (entry.sourceUrl || entry.url) === 'string';
}

/** Counts the panel and the report quote; derived, never written by hand. */
export function catalogueSummary() {
  const tally = (rows, access) =>
    rows.filter((entry) => entry.access === access).length;
  return {
    layers: WORLD_LAYERS.length,
    feeds: WORLD_FEEDS.length,
    liveLayers: tally(WORLD_LAYERS, 'live'),
    keyLayers: tally(WORLD_LAYERS, 'key'),
    staticLayers: tally(WORLD_LAYERS, 'static'),
    liveFeeds: tally(WORLD_FEEDS, 'live'),
  };
}

/** The catalogue as the API serves it: no reader internals, no source code. */
export function publicEntry(entry, kind) {
  return {
    id: entry.id,
    kind,
    label: entry.label ?? entry.name,
    category: entry.category,
    provider: entry.provider,
    attribution: entry.attribution,
    license: entry.license,
    access: entry.access,
    ...(entry.sourceUrl ? { sourceUrl: entry.sourceUrl } : {}),
    ...(entry.url ? { sourceUrl: entry.url } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...(entry.unit ? { unit: entry.unit } : {}),
    ...(entry.sample ? { sample: entry.sample } : {}),
  };
}

export function publicCatalogue() {
  return {
    origin: CATALOGUE_ORIGIN,
    summary: catalogueSummary(),
    layers: WORLD_LAYERS.map((entry) => publicEntry(entry, 'layer')),
    feeds: WORLD_FEEDS.map((entry) => publicEntry(entry, 'feed')),
  };
}

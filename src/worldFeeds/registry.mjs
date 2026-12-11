/**
 * Registre des couches et des flux repris du catalogue worldmonitor.
 *
 * `catalogue.json` ne contient que des faits de catalogue : identifiant de
 * couche, libellé, catégorie, fournisseur, adresse annoncée. Aucun code du
 * dépôt amont n'est repris ; la lecture des flux est écrite ici, avec les
 * lecteurs d'ATLAS.
 *
 * `measurements.json` porte le relevé mesuré, couche par couche : une requête
 * réelle par adresse, son code HTTP, sa taille, son échantillon borné, et le
 * verdict qui en découle. C'est lui qui décide de l'état d'accès, jamais le
 * libellé de la couche.
 *
 * Trois états, dits une seule fois :
 * - `live`        : la source répond sans clé et un lecteur la lit ici.
 * - `key`         : la source refuse la lecture sans clé ; `reason` dit laquelle.
 * - `unavailable` : aucune source publique lisible (jeu embarqué dans la
 *   source, source morte, réponse non bornée) ; `reason` dit pourquoi.
 */
import catalogue from './catalogue.json' with { type: 'json' };
import measurements from './measurements.json' with { type: 'json' };

export const CATALOGUE_ORIGIN = catalogue.origin;
export const MEASURED_AT = measurements.measuredAt;
export const MEASUREMENT_METHOD = measurements.method;

const MEASURED = measurements.layers;

/** A catalogue row with the measured verdict applied, when there is one. */
function mergedLayer(entry) {
  const fact = MEASURED[entry.id];
  if (!fact) return Object.freeze({ ...entry });
  const { reason, sources, access, ...rest } = fact;
  const merged = { ...entry, ...rest, access: access || entry.access };
  // The catalogue's provisional reason describes an unmeasured entry; the
  // measurement replaces it, and a live entry carries none.
  delete merged.reason;
  if (reason) merged.reason = reason;
  if (sources) {
    merged.sources = Object.freeze(sources.map((source) => Object.freeze({ ...source })));
    merged.sourceUrl = merged.sourceUrl || sources[0]?.url;
  }
  if (merged.probe) merged.probe = Object.freeze({ ...merged.probe });
  return Object.freeze(merged);
}

export const WORLD_LAYERS = Object.freeze(catalogue.layers.map(mergedLayer));
export const WORLD_FEEDS = Object.freeze(
  catalogue.feeds.map((entry) => Object.freeze({ ...entry })),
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
    unavailableLayers: tally(WORLD_LAYERS, 'unavailable'),
    liveFeeds: tally(WORLD_FEEDS, 'live'),
    measuredAt: MEASURED_AT,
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
    ...(entry.sourceUrl || entry.url
      ? { sourceUrl: entry.sourceUrl || entry.url }
      : {}),
    ...(entry.sources ? { sources: entry.sources } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...(entry.unit ? { unit: entry.unit } : {}),
    ...(entry.sample ? { sample: entry.sample } : {}),
    ...(entry.probe?.http || entry.probe?.bytes
      ? { probe: { http: entry.probe.http, bytes: entry.probe.bytes } }
      : {}),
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

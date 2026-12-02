/**
 * The live sources a probe actually confirmed, as application layers.
 *
 * Only rows whose audit recorded a success become layers: a source that needs a
 * key (AISStream, OpenAQ) stays in `src/live/sources.json` with its refusal
 * instead of silently producing an empty layer. Every id exported here must also
 * own a token in `LAYER_STATE_REGISTRY`, because the manager refuses a
 * registration without a serialization disposition.
 */
import { createLiveLayer } from '../../live/layer.mjs';
import { liveLayerEntries } from '../../live/registry.mjs';

/**
 * The catalog publishes one layer per dataset kind: stand-alone feeds, then the
 * four grouped layers that read every member endpoint (672 GBFS systems, 424
 * GTFS-RT feeds). The per-source rows stay in `src/live/sources.json` as the
 * evidence ledger, so nothing is lost and the panel is not 1 096 near-copies.
 */
export const LIVE_LAYER_ENTRIES = Object.freeze(
  liveLayerEntries()
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id)),
);

export const LIVE_LAYER_IDS = Object.freeze(
  LIVE_LAYER_ENTRIES.map((entry) => entry.id),
);

/** One layer by id, with the manager-ready lifecycle. */
export function createLiveSourceLayer(id, options) {
  const entry = LIVE_LAYER_ENTRIES.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`Live source is not confirmed: ${id}`);
  return createLiveLayer(entry, options);
}

/** A grouped layer, or a throw naming the missing group. */
export function createGroupedLiveLayer(id, options) {
  const entry = LIVE_LAYER_ENTRIES.find(
    (candidate) => candidate.id === id && candidate.grouped !== false,
  );
  if (!entry) throw new Error(`Unknown live layer group: ${id}`);
  return createLiveLayer(entry, options);
}

/** Every confirmed live layer, in stable id order. */
export function createLiveSourceLayers(options) {
  return LIVE_LAYER_IDS.map((id) => createLiveSourceLayer(id, options));
}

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
import { confirmedLiveSources } from '../../live/registry.mjs';

export const LIVE_LAYER_ENTRIES = Object.freeze(
  confirmedLiveSources()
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

/** Every confirmed live layer, in stable id order. */
export function createLiveSourceLayers(options) {
  return LIVE_LAYER_IDS.map((id) => createLiveSourceLayer(id, options));
}

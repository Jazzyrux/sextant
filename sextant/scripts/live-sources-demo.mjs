#!/usr/bin/env node
/**
 * Collect from the wired live layers using the repository's own code.
 *
 *   node scripts/live-sources-demo.mjs
 *   node scripts/live-sources-demo.mjs --id pegelonline --id sncf-gtfsrt
 *
 * It drives `createLiveSourceLayer(id).refresh()` — the same function the data
 * manager calls on enable — and prints what came back, so a source that answers
 * 200 but yields no located feature is visible instead of counted as a success.
 */
import {
  createLiveSourceLayer,
  LIVE_LAYER_IDS,
} from '../src/layers/liveSources/index.js';

const args = process.argv.slice(2);
const requested = args.reduce((ids, arg, index) => {
  if (arg === '--id') ids.push(args[index + 1]);
  return ids;
}, []);

const DEFAULT_SAMPLE = [
  'pegelonline',
  'hubeau-hydrometrie',
  'nifc-wildfires',
  'live-transit-vehicles',
];
const ids = (requested.length ? requested : DEFAULT_SAMPLE).filter(Boolean);

let failed = 0;
for (const id of ids) {
  if (!LIVE_LAYER_IDS.includes(id)) {
    console.log(`skip ${id.padEnd(22)} not a confirmed live layer`);
    failed += 1;
    continue;
  }
  const layer = createLiveSourceLayer(id);
  const started = Date.now();
  try {
    await layer.refresh();
    const snapshot = layer.getSnapshot();
    const located = (snapshot?.features || []).filter(
      (feature) => feature.lat !== null && feature.lon !== null,
    );
    const detail =
      snapshot?.meta?.tripUpdates !== undefined
        ? `${snapshot.meta.tripUpdates} trip updates · ${snapshot.meta.alerts} alertes`
        : `${snapshot?.features?.length ?? 0} objets`;
    console.log(
      `ok   ${id.padEnd(22)} ${layer.protocol.padEnd(10)} ${detail} · ` +
        `${located.length} géolocalisés · ${Date.now() - started} ms`,
    );
    if (located[0])
      console.log(
        `     exemple ${located[0].id} @ ${Number(located[0].lat).toFixed(4)}, ${Number(located[0].lon).toFixed(4)}`,
      );
  } catch (error) {
    failed += 1;
    console.log(
      `ko   ${id.padEnd(22)} ${String(error?.message || error).slice(0, 120)}`,
    );
  }
}
process.exitCode = failed ? 1 : 0;

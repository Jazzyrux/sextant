#!/usr/bin/env node
/**
 * Collecte réelle, une source par protocole, pour prouver que le branchement
 * produit des objets tracables et pas seulement des statuts HTTP.
 *
 *   node sextant-live/scripts/demo.mjs
 *   node sextant-live/scripts/demo.mjs --id pegelonline
 */
import { collectSnapshot } from '../src/adapters.mjs';
import { loadRegistry } from '../src/registry.mjs';

const SAMPLES = [
  'pegelonline', // http-json
  'nifc-wildfires', // geojson
  'sncf-gtfsrt', // gtfs-rt
  'wikimedia-eventstreams', // sse
  'digitraffic-road', // http-json, gros volume
];

const only = process.argv.includes('--id') ? process.argv[process.argv.indexOf('--id') + 1] : null;
const entries = loadRegistry();
const targets = only ? entries.filter((entry) => entry.id === only) : entries.filter((entry) => SAMPLES.includes(entry.id));

let failed = 0;
for (const entry of targets) {
  const started = Date.now();
  try {
    const snapshot = await collectSnapshot(entry, { timeoutMs: 20_000 });
    const located = snapshot.features.filter((feature) => feature.lat !== null && feature.lon !== null);
    const extra = snapshot.events?.length ?? snapshot.messages?.length ?? 0;
    const detail = snapshot.meta?.tripUpdates !== undefined
      ? `${snapshot.meta.tripUpdates} trip updates · ${snapshot.meta.alerts} alertes`
      : `${extra} messages`;
    console.log(
      `ok  ${entry.id.padEnd(24)} ${entry.protocol.padEnd(10)} ` +
        `${snapshot.features.length} objets · ${located.length} géolocalisés · ${detail} · ${Date.now() - started} ms`,
    );
    if (located[0]) console.log(`    exemple: ${located[0].id} @ ${located[0].lat?.toFixed(4)}, ${located[0].lon?.toFixed(4)}`);
  } catch (error) {
    failed += 1;
    console.log(`ko  ${entry.id.padEnd(24)} ${String(error?.message || error).slice(0, 120)}`);
  }
}
process.exitCode = failed ? 1 : 0;

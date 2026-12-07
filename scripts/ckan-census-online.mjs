#!/usr/bin/env node
/**
 * Online pass over the packages left `no-location` by the metadata census.
 * Reads the two most promising resources of each package (ArcGIS, WFS,
 * GeoJSON, KML, CSV/Excel, datastore) with a bounded timeout, and checkpoints
 * every result in SQLite. Re-running resumes with packages never probed.
 *
 *   node scripts/ckan-census-online.mjs --limit 200 --concurrency 4 --rounds 5
 */
import {
  censusStatus,
  closeCensus,
  openCensus,
  probeCensusOnline,
} from '../services/pipeline/ckanCensus.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}
const limit = Math.max(1, Number(option('--limit', 200)) || 200);
const concurrency = Math.max(1, Number(option('--concurrency', 4)) || 4);
const rounds = Math.max(1, Number(option('--rounds', 1)) || 1);
const timeoutMs = Math.max(1000, Number(option('--timeout', 12000)) || 12000);
const maxResources = Math.max(1, Math.min(4, Number(option('--max-resources', 2)) || 2));
const maxPriority = Math.max(0, Number(option('--max-priority', 0)) || 0);
const resourceKinds = option('--kind', '') || null;

const db = openCensus();
try {
  for (let round = 1; round <= rounds; round += 1) {
    const result = await probeCensusOnline({
      db,
      limit,
      concurrency,
      timeoutMs,
      maxResources,
      maxPriority,
      resourceKinds,
      onProgress: (event) => {
        if (event.done % 25 === 0)
          console.error(
            `[online ${round}] ${event.done}/${event.total} · ${event.connected} connectés · dernier ${event.status}`,
          );
      },
    });
    console.log(JSON.stringify({ round, ...result }, null, 2));
    const status = censusStatus({ db });
    console.error(
      `[online ${round}] restant ${status.byStatus['no-location'] || 0} no-location · ${status.points} points`,
    );
    if (result.done === 0) break;
  }
} finally {
  closeCensus(db);
}

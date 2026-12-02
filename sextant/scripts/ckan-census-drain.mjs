#!/usr/bin/env node
/**
 * Drain the pending CKAN queue in one process, batch after batch. Keeping the
 * process alive keeps the country gazetteers warm; every batch resumes from
 * SQLite, so an interrupted run loses at most the batch in flight.
 *
 *   node scripts/ckan-census-drain.mjs [--limit 25000] [--concurrency 8]
 *                                      [--retry] [--max-priority 90]
 */
import {
  censusStatus,
  closeCensus,
  examineCensus,
  openCensus,
} from '../services/pipeline/ckanCensus.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}
const flag = (name) => process.argv.includes(name);
const limit = Math.max(1, Number(option('--limit', 25000)) || 25000);
const concurrency = Math.max(1, Number(option('--concurrency', 8)) || 8);
const retry = flag('--retry');
const maxPriority = Math.max(0, Number(option('--max-priority', 0)) || 0);
const statuses = option('--status', null)?.split(',').map((entry) => entry.trim()).filter(Boolean) || null;

const db = openCensus();
let batch = 0;
try {
  for (;;) {
    const before = censusStatus({ db });
    const pending = before.byStatus.pending || 0;
    if (pending === 0 && !retry) break;
    batch += 1;
    const result = await examineCensus({
      db,
      limit,
      concurrency,
      retry,
      maxPriority,
      statuses,
      offline: flag('--offline'),
      onProgress: (event) => {
        if (event.done % 2500 === 0)
          console.error(
            `[drain ${batch}] ${event.done}/${limit} · ${event.connected} connectés · ${event.points} points · ${event.status}`,
          );
      },
    });
    const after = censusStatus({ db });
    console.log(
      `Lot ${batch} : ${result.done} examinés, ${result.connected} connectés, ${result.points} points · restant ${after.byStatus.pending || 0}/${after.byStatus.connected || 0} · total ${after.points}`,
    );
    if (result.done === 0) break;
    if (retry && result.done < limit) break;
  }
  const final = censusStatus({ db });
  console.log(
    `Terminé : ${final.datasets} jeux, ${final.points} points, statuts ${JSON.stringify(final.byStatus)}`,
  );
} finally {
  closeCensus(db);
}

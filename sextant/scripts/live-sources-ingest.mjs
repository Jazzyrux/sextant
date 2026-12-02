#!/usr/bin/env node
/**
 * Collect every catalogue candidate once, through the repository's own
 * adapters, and keep only the sources that actually returned data.
 *
 *   node scripts/live-sources-ingest.mjs candidates.json --out verified.json
 *
 * A 200 is not proof: a feed can answer an empty protobuf or a station list
 * with no coordinates. `--min-items` (default 1) is the bar a row must clear,
 * and `located` records how many items carried a latitude/longitude, so the
 * demo can fly to them. Nothing is written into `src/live/sources.json` here —
 * the caller decides what to promote.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { collectSnapshot } from '../src/live/adapters.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    'min-items': { type: 'string', default: '1' },
    concurrency: { type: 'string', default: '16' },
    timeout: { type: 'string', default: '25000' },
    only: { type: 'string' },
  },
});
const input = positionals[0];
if (!input) {
  console.error(
    'usage: node scripts/live-sources-ingest.mjs <candidates.json> [--out file]',
  );
  process.exit(2);
}
const minItems = Number(values['min-items']) || 1;
const concurrency = Math.max(1, Number(values.concurrency) || 16);
const timeoutMs = Number(values.timeout) || 25_000;
const only = values.only ? new Set(values.only.split(',')) : null;

const candidates = JSON.parse(readFileSync(resolve(input), 'utf8'));
const list = [
  ...(candidates.gbfs || []).map((row) => ({ ...row, protocol: 'gbfs' })),
  ...(candidates.gtfs || []).map((row) => ({ ...row, protocol: 'gtfs-rt' })),
].filter((row) => !only || only.has(row.kind));

const results = [];
let cursor = 0;
let done = 0;
async function worker() {
  while (cursor < list.length) {
    const candidate = list[cursor];
    cursor += 1;
    const started = Date.now();
    try {
      const snapshot = await collectSnapshot(
        { id: candidate.url, url: candidate.url, protocol: candidate.protocol },
        { timeoutMs },
      );
      const features = snapshot?.features || [];
      const items =
        features.length +
        (snapshot?.meta?.tripUpdates || 0) +
        (snapshot?.meta?.alerts || 0);
      if (items >= minItems) {
        results.push({
          ...candidate,
          verifiedAt: new Date().toISOString(),
          items,
          located: features.filter(
            (feature) =>
              Number.isFinite(feature.lat) && Number.isFinite(feature.lon),
          ).length,
          meta: snapshot?.meta || {},
          ms: Date.now() - started,
        });
      }
    } catch {
      // An unreachable or empty source is simply not promoted; the audit keeps
      // the refusal, this pass keeps the sources that answered with data.
    }
    done += 1;
    if (done % 50 === 0)
      console.log(
        `${done}/${list.length} collected · ${results.length} with data`,
      );
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

const out = values.out || 'verified.json';
writeFileSync(
  resolve(out),
  `${JSON.stringify({ generated: new Date().toISOString(), candidates: list.length, verified: results }, null, 1)}\n`,
);
console.log(
  `${list.length} candidates · ${results.length} returned data · ${results.filter((row) => row.located > 0).length} located`,
);
console.log(`report: ${resolve(out)}`);

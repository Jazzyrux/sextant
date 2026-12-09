#!/usr/bin/env node
/**
 * Export the ATLAS cockpit read model as one dated snapshot.
 *
 * The snapshot is built from the same read model the local cockpit serves, so
 * a consumer never reaches the 63 GB book or StarNet's local API. No number is
 * typed by hand here.
 *
 *   node scripts/export-atlas-cockpit.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { atlasCockpitSnapshot } from '../services/starnet/core/atlasCockpit.js';

// The exporter runs outside the StarNet service, so it must load the same
// checkout configuration to find `GEV_BUSINESS_DB`.
try {
  process.loadEnvFile?.('.env');
} catch {
  // An env-less export still writes the coverage snapshot, just without the
  // live book count.
}

const root = process.cwd();
const out = join(root, 'data/atlas/cockpit.json');
const snapshot = atlasCockpitSnapshot({ root, measureBook: true });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(snapshot, null, 2)}\n`);
const countFile = join(root, 'data/atlas/book-count.json');
mkdirSync(dirname(countFile), { recursive: true });
writeFileSync(
  countFile,
  `${JSON.stringify({ rows: snapshot.summary.bookRows, measuredAt: snapshot.asOf }, null, 2)}\n`,
);
console.log(
  `cockpit ATLAS exporté : ${out} · ${snapshot.summary.bookRows ?? '—'} lignes · ${snapshot.asOf}`,
);

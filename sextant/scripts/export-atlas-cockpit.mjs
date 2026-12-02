#!/usr/bin/env node
/**
 * Export the ATLAS cockpit read model to the static demo.
 *
 * The public page has no access to the 63 GB book or to StarNet's local API.
 * It gets one dated snapshot instead, built from the same read model the local
 * cockpit serves. No number is typed by hand here.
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
const out = join(root, 'deploy/demo-proxy/public/atlas/data.json');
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

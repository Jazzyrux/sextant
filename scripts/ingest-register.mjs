#!/usr/bin/env node
/**
 * Import a prepared register JSONL into a Sextant business database.
 *
 *   node scripts/ingest-register.mjs \
 *     --input .gev/datasets/brreg.jsonl.gz \
 *     --db .gev/business-norway.sqlite
 *
 * The importer writes the registry's own facts and nothing else: no guessed
 * coordinates, no invented revenue, no email pattern. Records without a name or
 * an organisation number are skipped. The target DB is separate from the demo
 * book by default, so a bulk import never pollutes the live map.
 */

import { createReadStream, existsSync, mkdirSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openWriteStore, postgresWriteUrl, writeStoreKind } from '../services/starnet/agents/pgStore.mjs';
import { acquirePostgresWriteLock } from '../services/starnet/agents/writeLock.mjs';
import {
  classifyCompanyName,
  sectorForNace,
} from '../services/starnet/agents/sectorModel.js';

const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    db: { type: 'string', default: '.gev/business-norway.sqlite' },
    limit: { type: 'string', default: '0' },
    batch: { type: 'string', default: '1000' },
  },
});

const input = resolve(values.input || '.gev/datasets/brreg.jsonl.gz');
const dbPath = resolve(values.db);
if (!existsSync(input)) {
  console.error(
    `ingest-register: missing ${input}; run scripts/prepare-register-data.py first`,
  );
  process.exit(1);
}
mkdirSync(dirname(dbPath), { recursive: true });
const limit = Math.max(0, Number(values.limit) || 0);
const batchSize = Math.max(100, Number(values.batch) || 1000);
// PostgreSQL quand c'est le carnet configuré : le SQLite local n'est plus lu
// par le hub, y écrire créerait une divergence silencieuse.
const store = await openWriteStore({ file: dbPath });
const releaseLock =
  writeStoreKind() === 'postgres'
    ? await acquirePostgresWriteLock({
        url: postgresWriteUrl(),
        label: 'sextant:business-import',
      })
    : async () => {};
const started = Date.now();
let read = 0;
let written = 0;
let skipped = 0;
let modelFilled = 0;
let batch = [];

function year(value) {
  const match = /^(\d{4})/.exec(String(value || ''));
  return match ? Number(match[1]) : null;
}

function toCompany(record) {
  const nace = record.nace || null;
  const city = record.city || null;
  const postal = record.postalCode || null;
  const street = record.address || null;
  const address = [street, postal, city].filter(Boolean).join(', ') || null;
  const employees = Number(record.employees);
  let sector = sectorForNace(nace);
  let sectorModel = null;
  if (sector === 'other') {
    const prediction = classifyCompanyName(record.name);
    if (prediction && prediction.confidence >= 0.6 && prediction.margin >= 1) {
      sector = prediction.sector;
      sectorModel = {
        sector: prediction.sector,
        confidence: prediction.confidence,
        margin: prediction.margin,
        version: prediction.modelVersion,
      };
      modelFilled += 1;
    }
  }
  const description = record.activity || record.naceLabel || null;
  const fields = [
    record.name,
    record.org,
    city,
    address,
    record.phone || record.email || record.website,
    record.employees,
    sector !== 'other',
  ].filter(Boolean).length;
  return {
    source: 'brreg',
    sourceId: record.org,
    registry: 'Enhetsregisteret',
    registryUrl: `https://data.brreg.no/enhetsregisteret/api/enheter/${record.org}`,
    name: record.name,
    legalName: record.name,
    country: 'NO',
    city,
    postalCode: postal,
    address,
    sector,
    industry: record.naceLabel || null,
    website: record.website,
    phone: record.phone,
    email: record.email,
    employees: Number.isFinite(employees) ? employees : null,
    founded: year(record.founded),
    description: description ? String(description).slice(0, 1500) : null,
    completeness: Math.round((fields / 8) * 100),
    confidence: 'high',
    enrichState: 'imported',
    demo: false,
    evidence: {
      licence: 'NLOD 2.0',
      registry: 'Brreg Enhetsregisteret',
      retrievedAt: '2026-11-12',
      nace,
      legalForm: record.legalForm || null,
      vat: record.vat === 'true',
      bankrupt: record.bankrupt === 'true',
      coordinates: null,
      sectorModel,
    },
  };
}

async function flush() {
  if (!batch.length) return;
  written += await store.upsertMany(batch);
  batch = [];
}

const stream = createReadStream(input).pipe(createGunzip());
const lines = createInterface({ input: stream, crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  read += 1;
  if (limit && read > limit) break;
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    skipped += 1;
    continue;
  }
  if (!record.name || !record.org) {
    skipped += 1;
    continue;
  }
  batch.push(toCompany(record));
  if (batch.length >= batchSize) {
    await flush();
    if (written % 100_000 === 0)
      console.log(`${written.toLocaleString('fr-FR')} fiches importées…`);
  }
}
await flush();
await store.close();
await releaseLock();
console.log(
  `${written.toLocaleString('fr-FR')} fiches dans ${store.kind === 'postgres' ? `PostgreSQL (${postgresWriteUrl()?.replace(/:[^:@/]+@/, ':***@')})` : dbPath} · ${skipped} ignorées · ${modelFilled.toLocaleString('fr-FR')} secteurs remplis par le modèle · ${Math.round((Date.now() - started) / 1000)} s`,
);

#!/usr/bin/env node
/**
 * Write the dated, real Australian shipwreck extract used by the nautical
 * journey (W01).
 *
 * The extract is not a fixture: it is the real Wikidata answer to the query the
 * shipwrecks layer already uses, filtered to the Australian bounding box. It is
 * small enough to commit, so the journey and the question replay read the same
 * real records without a network call.
 *
 *   node scripts/nautique-extract.mjs           # fetch and write
 *   node scripts/nautique-extract.mjs --check   # verify the file is current
 *
 * Wikidata is CC0. The query and its retrieval date travel with the file.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  WIKIDATA_QUERY,
  normalizeWikidataResults,
} from '../src/layers/shipwrecks/records.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'data/nautique/australia-wrecks.json');
const CHECK = process.argv.includes('--check');

// Australian waters, broad enough for wrecks near the coast and its islands.
export const AU_BOX = Object.freeze({ minLat: -45, maxLat: -9, minLon: 110, maxLon: 155 });

const NAME = 'Sextant nautical journey (W01)';

function inAustralia(record) {
  return (
    record.lat > AU_BOX.minLat &&
    record.lat < AU_BOX.maxLat &&
    record.lon > AU_BOX.minLon &&
    record.lon < AU_BOX.maxLon
  );
}

async function fetchRecords() {
  const url =
    'https://query.wikidata.org/sparql?format=json&query=' +
    encodeURIComponent(WIKIDATA_QUERY);
  const response = await fetch(url, {
    headers: { 'User-Agent': NAME, Accept: 'application/json' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
  const payload = await response.json();
  return normalizeWikidataResults(payload);
}

function pick(record) {
  return {
    id: record.id,
    source: record.source,
    name: record.name,
    vesselType: record.vesselType,
    lat: record.lat,
    lon: record.lon,
    year: record.year,
    date: record.date,
    dating: record.dating,
    casualties: record.casualties,
    survivors: record.survivors,
    notes: record.notes,
    url: record.url,
  };
}

if (CHECK) {
  const saved = JSON.parse(await readFile(OUT, 'utf8'));
  if (!Array.isArray(saved.records) || saved.records.length < 10)
    throw new Error('extract is missing or too small');
  if (saved.license !== 'CC0-1.0')
    throw new Error('extract does not declare CC0-1.0');
  console.log(
    `ok: ${saved.records.length} real records, retrieved ${saved.retrievedAt}`,
  );
  process.exit(0);
}

const records = (await fetchRecords()).filter(inAustralia);
if (records.length < 10)
  throw new Error(`only ${records.length} Australian records: refusing to write`);

const body = {
  domain: 'nautique-australie',
  retrievedAt: new Date().toISOString(),
  source: 'Wikidata Query Service',
  sourceUrl: 'https://query.wikidata.org/',
  license: 'CC0-1.0',
  licenseUrl: 'https://www.wikidata.org/wiki/Wikidata:Licensing',
  query:
    'WIKIDATA_QUERY from src/layers/shipwrecks/records.js, filtered to ' +
    `lat ${AU_BOX.minLat}..${AU_BOX.maxLat}, lon ${AU_BOX.minLon}..${AU_BOX.maxLon}`,
  note:
    'Real records, not fixtures. An empty value means Wikidata does not say it.',
  records: records.map(pick).sort((a, b) => a.id.localeCompare(b.id)),
};

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(body, null, 2)}\n`);
console.log(`wrote ${records.length} records to ${path.relative(ROOT, OUT)}`);

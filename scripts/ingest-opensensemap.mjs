#!/usr/bin/env node
/**
 * Build the citizen-sensor seed from the openSenseMap catalogue.
 *
 * The live catalogue does not hardcode ten thousand rows: this script keeps a
 * compact, deduplicated seed (`src/live/citizenSensors.json`, one array per
 * fixed box: id, name, latitude, longitude) and `src/live/registry.mjs`
 * derives every catalogue field from it. Re-running the script against the same
 * catalogue produces the same seed, so ids stay stable.
 *
 * The seed is sampled once: an evenly spaced probe verifies that the catalogue
 * really serves per-box endpoints, and the script refuses to write if any
 * sampled box fails. Ten thousand individual handshakes would outlive the
 * freshness they certify.
 *
 * Usage: node scripts/ingest-opensensemap.mjs [--limit N] [--sample 150]
 *
 * Without `--limit` the seed keeps every eligible box the catalogue publishes,
 * so the live set grows with openSenseMap instead of being pinned to a round
 * number. `--limit` stays available to freeze a smaller sample.
 */
import { readFile, writeFile } from 'node:fs/promises';

const BOXES_URL = 'https://api.opensensemap.org/boxes?format=json';
const SEED_PATH = new URL('../src/live/citizenSensors.json', import.meta.url);
const SAMPLE_CONCURRENCY = 24;

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number.parseInt(process.argv[index + 1], 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const limit = option('limit', Number.POSITIVE_INFINITY);
const sampleSize = option('sample', 150);

async function getJson(url, { timeoutMs = 20_000 } = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response.json();
}

/** Fixed boxes that published a measurement and carry a point. */
function eligible(box) {
  const coordinates = box?.currentLocation?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return false;
  if (!coordinates.every((value) => Number.isFinite(value))) return false;
  if (box.exposure === 'mobile') return false;
  return (
    Array.isArray(box.sensors) &&
    box.sensors.some((sensor) => sensor?.lastMeasurement)
  );
}

function entry(box) {
  const name = String(box.name || 'Capteur citoyen')
    .trim()
    .slice(0, 80);
  return [
    String(box._id),
    name,
    Number(box.currentLocation.coordinates[1]),
    Number(box.currentLocation.coordinates[0]),
  ];
}

function sampleOf(boxes, size) {
  if (boxes.length <= size) return boxes;
  const step = boxes.length / size;
  return Array.from(
    { length: size },
    (_, index) => boxes[Math.floor(index * step)],
  );
}

async function probeSample(boxes) {
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < boxes.length) {
      const box = boxes[cursor];
      cursor += 1;
      try {
        await getJson(`https://api.opensensemap.org/boxes/${box._id}`, {
          timeoutMs: 12_000,
        });
        results.push({ ok: true });
      } catch (error) {
        results.push({ ok: false, error: String(error) });
      }
    }
  }
  const pool = Math.min(SAMPLE_CONCURRENCY, boxes.length);
  await Promise.all(Array.from({ length: pool }, worker));
  return results;
}

const catalogue = await getJson(BOXES_URL, { timeoutMs: 120_000 });
if (!Array.isArray(catalogue))
  throw new Error('openSenseMap: boxes is not a list');

const selected = catalogue
  .filter(eligible)
  .sort((a, b) => (a._id < b._id ? -1 : 1))
  .slice(0, limit);
if (Number.isFinite(limit) && selected.length < limit)
  throw new Error(
    `openSenseMap: ${selected.length} eligible boxes, ${limit} requested`,
  );
if (!selected.length) throw new Error('openSenseMap: no eligible box');

const probe = await probeSample(sampleOf(selected, sampleSize));
const failed = probe.filter((result) => !result.ok);
if (failed.length)
  throw new Error(
    `openSenseMap: ${failed.length}/${probe.length} sampled boxes failed: ${failed[0].error}`,
  );

const entries = selected.map(entry);
if (new Set(entries.map(([id]) => id)).size !== entries.length)
  throw new Error('openSenseMap: duplicate box id');

const seed = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'https://api.opensensemap.org/boxes?format=json',
  verified: `sonde ${probe.length}/${entries.length} boîtes, toutes 2xx`,
  count: entries.length,
  entries,
};
await writeFile(SEED_PATH, `${JSON.stringify(seed)}\n`);
console.log(
  `openSenseMap: ${entries.length} capteurs écrits dans ${SEED_PATH.pathname}`,
);

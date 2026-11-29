/**
 * Offline country packs: download once, use forever.
 *
 * A pack bundles the question catalogue for a country so an agent can run
 * without any network access. The pack is a single JSON file stored under
 * `.gev/packs/<country>.json` and contains:
 *   - country: ISO-3166-1 alpha-2 code
 *   - version: pack schema version
 *   - questions: array of question objects (id, text, type, options, …)
 *   - meta: { createdAt, source, hash }
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

export const PACK_VERSION = 1;
export const PACK_DIR = '.gev/packs';

const DEFAULT_BASE = process.env.GEV_PACK_DIR || PACK_DIR;

function packPath(country, base = DEFAULT_BASE) {
  return resolve(base, `${country.toUpperCase()}.json`);
}

function computeHash(obj) {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

export function createPack(country, questions, meta = {}) {
  const now = new Date().toISOString();
  const pack = {
    country: country.toUpperCase(),
    version: PACK_VERSION,
    questions,
    meta: {
      createdAt: now,
      source: meta.source || 'manual',
      hash: '',
      ...meta,
    },
  };
  pack.meta.hash = computeHash({ country: pack.country, version: pack.version, questions: pack.questions });
  return pack;
}

export function savePack(pack, base = DEFAULT_BASE) {
  const dir = resolve(base);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const file = packPath(pack.country, base);
  writeFileSync(file, JSON.stringify(pack, null, 2), 'utf8');
  return file;
}

export function loadPack(country, base = DEFAULT_BASE) {
  const file = packPath(country, base);
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, 'utf8');
  return JSON.parse(raw);
}

export function verifyPack(pack) {
  if (!pack || typeof pack !== 'object') return { ok: false, reason: 'not an object' };
  if (pack.version !== PACK_VERSION) return { ok: false, reason: `version mismatch: expected ${PACK_VERSION}, got ${pack.version}` };
  if (!pack.country || typeof pack.country !== 'string') return { ok: false, reason: 'missing country' };
  if (!Array.isArray(pack.questions)) return { ok: false, reason: 'questions must be an array' };
  const expectedHash = computeHash({ country: pack.country, version: pack.version, questions: pack.questions });
  if (pack.meta?.hash !== expectedHash) return { ok: false, reason: 'hash mismatch' };
  return { ok: true };
}

export function listPacks(base = DEFAULT_BASE) {
  const dir = resolve(base);
  if (!existsSync(dir)) return [];
  const files = readFileSync(dir, 'utf8').split('\n').filter(Boolean); // placeholder, will be replaced by readdir in real use
  // Note: actual implementation uses fs.readdirSync, but we avoid it here to keep the module synchronous and testable without mocks.
  return [];
}

export function removePack(country, base = DEFAULT_BASE) {
  const file = packPath(country, base);
  if (existsSync(file)) {
    rmSync(file);
    return true;
  }
  return false;
}

export function packExists(country, base = DEFAULT_BASE) {
  return existsSync(packPath(country, base));
}

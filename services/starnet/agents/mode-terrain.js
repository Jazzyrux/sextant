/**
 * Field mode (mode-terrain) for one-handed mobile use.
 *
 * Provides an offline-first pack, a deferred sync queue with explicit
 * conflict reporting, and small viewport helpers for single-hand operation.
 * No network at import time; all I/O is explicit.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { openBusinessStore } from './store.js';

export const TERRAIN_DEFAULTS = Object.freeze({
  packName: 'terrain-pack',
  maxPackSizeMB: 200,
  syncBatchSize: 50,
  conflictStrategy: 'explicit', // 'explicit' | 'server-wins' | 'local-wins'
  viewport: {
    width: 390,
    height: 600,
    thumbRadius: 48,
  },
});

const TERRAIN_DIR = '.gev/terrain';
const PACK_INDEX = 'index.json';
const SYNC_QUEUE = 'sync-queue.jsonl';
const CONFLICTS_LOG = 'conflicts.jsonl';

function terrainRoot(customRoot) {
  return resolve(process.env.GEV_TERRAIN_DIR || customRoot || TERRAIN_DIR);
}

function ensureDir(path) {
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
}

function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(path, data) {
  ensureDir(dirname(path));
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
}

function appendLine(path, line) {
  ensureDir(dirname(path));
  writeFileSync(path, line + '\n', { flag: 'a', encoding: 'utf8' });
}

function readLines(path) {
  try {
    const content = readFileSync(path, 'utf8').trim();
    return content ? content.split('\n').map(JSON.parse) : [];
  } catch {
    return [];
  }
}

/**
 * Create or load a terrain pack.
 * A pack is a self-contained directory with an index and data files.
 */
export async function openTerrainPack(options = {}) {
  const root = terrainRoot(options.root);
  const name = options.name || TERRAIN_DEFAULTS.packName;
  const packDir = join(root, name);
  const indexPath = join(packDir, PACK_INDEX);

  ensureDir(packDir);

  let index = readJson(indexPath, {
    version: 1,
    name,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    bounds: null,
    layers: {},
    size: 0,
  });
  if (!existsSync(indexPath)) writeJson(indexPath, index);

  const store = await openBusinessStore({ root: packDir });

  async function persistIndex() {
    index.updatedAt = new Date().toISOString();
    writeJson(indexPath, index);
  }

  return {
    root: packDir,
    index,
    store,
    async addLayer(key, geojson) {
      const file = join(packDir, `${key}.geojson`);
      writeFileSync(file, JSON.stringify(geojson), 'utf8');
      const stats = { features: geojson.features?.length ?? 0, bytes: Buffer.byteLength(JSON.stringify(geojson)) };
      index.layers[key] = { file: `${key}.geojson`, ...stats, addedAt: new Date().toISOString() };
      await persistIndex();
      return stats;
    },
    async getLayer(key) {
      const meta = index.layers[key];
      if (!meta) return null;
      const file = join(packDir, meta.file);
      return readJson(file);
    },
    async removeLayer(key) {
      const meta = index.layers[key];
      if (!meta) return false;
      const file = join(packDir, meta.file);
      if (existsSync(file)) rmSync(file);
      delete index.layers[key];
      await persistIndex();
      return true;
    },
    async setBounds(bounds) {
      index.bounds = bounds;
      await persistIndex();
    },
    async close() {
      await store.close();
    },
  };
}

/**
 * Deferred synchronization queue.
 * Operations are appended as JSONL; conflicts are written to a separate log.
 */
export function createSyncQueue(options = {}) {
  const root = terrainRoot(options.root);
  const queuePath = join(root, SYNC_QUEUE);
  const conflictsPath = join(root, CONFLICTS_LOG);
  const batchSize = options.batchSize ?? TERRAIN_DEFAULTS.syncBatchSize;
  const strategy = options.conflictStrategy ?? TERRAIN_DEFAULTS.conflictStrategy;

  ensureDir(root);

  function enqueue(op) {
    const record = {
      id: crypto.randomUUID(),
      type: op.type, // 'create' | 'update' | 'delete'
      entity: op.entity, // 'business' | 'note' | 'media'
      payload: op.payload,
      timestamp: new Date().toISOString(),
      retries: 0,
    };
    appendLine(queuePath, JSON.stringify(record));
    return record.id;
  }

  function readQueue(limit = batchSize) {
    const all = readLines(queuePath);
    return all.slice(0, limit);
  }

  function removeProcessed(ids) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const all = readLines(queuePath);
    const remaining = all.filter((r) => !idSet.has(r.id));
    // Rewrite queue
    if (existsSync(queuePath)) rmSync(queuePath);
    for (const r of remaining) appendLine(queuePath, JSON.stringify(r));
  }

  // Retries live on disk, not in the batch object: `readQueue` builds fresh
  // records on every pass, so an in-memory increment would be forgotten and a
  // failing operation would be retried forever.
  function persistRetries(counts) {
    if (!counts.size) return;
    const all = readLines(queuePath);
    const next = all.map((row) =>
      counts.has(row.id) ? { ...row, retries: counts.get(row.id) } : row,
    );
    if (existsSync(queuePath)) rmSync(queuePath);
    for (const row of next) appendLine(queuePath, JSON.stringify(row));
  }

  function logConflict(local, remote, context = {}) {
    const record = {
      id: crypto.randomUUID(),
      local,
      remote,
      context,
      strategy,
      timestamp: new Date().toISOString(),
      resolved: false,
    };
    appendLine(conflictsPath, JSON.stringify(record));
    return record.id;
  }

  function readConflicts(unresolvedOnly = true) {
    const all = readLines(conflictsPath);
    return unresolvedOnly ? all.filter((c) => !c.resolved) : all;
  }

  function markConflictResolved(id, resolution) {
    const all = readLines(conflictsPath);
    const idx = all.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    all[idx] = { ...all[idx], resolved: true, resolution, resolvedAt: new Date().toISOString() };
    if (existsSync(conflictsPath)) rmSync(conflictsPath);
    for (const r of all) appendLine(conflictsPath, JSON.stringify(r));
    return true;
  }

  return {
    enqueue,
    readQueue,
    removeProcessed,
    logConflict,
    readConflicts,
    markConflictResolved,
    async drain(handler) {
      let processed = 0;
      while (true) {
        const batch = readQueue(batchSize);
        if (!batch.length) break;
        const ids = [];
        const retries = new Map();
        for (const op of batch) {
          try {
            await handler(op);
            ids.push(op.id);
            processed++;
          } catch (err) {
            if (err.conflict) {
              // A conflict is an outcome, not a retry: the clash is written to
              // the conflict log, which is what lets it be resolved, and the
              // operation leaves the queue counted like any other handled one.
              // Retrying it here only re-threw the same error until the queue
              // gave up silently.
              logConflict(err.local, err.remote, { operation: op });
              ids.push(op.id);
              processed++;
              continue;
            }
            const attempts = (op.retries || 0) + 1;
            retries.set(op.id, attempts);
            if (attempts >= 3) {
              ids.push(op.id); // give up after 3 retries
            }
          }
        }
        removeProcessed(ids);
        persistRetries(retries);
      }
      return processed;
    },
  };
}

/**
 * Viewport helpers for one-handed map interaction.
 * Returns a normalized thumb zone and hit-test utilities.
 */
export function createViewportHelper(options = {}) {
  const vp = { ...TERRAIN_DEFAULTS.viewport, ...options };
  const { width, height, thumbRadius } = vp;

  // Bottom-right thumb zone (portrait, right-handed)
  const thumbZone = {
    x: width - thumbRadius - 16,
    y: height - thumbRadius - 16,
    radius: thumbRadius,
  };

  function inThumbZone(x, y) {
    const dx = x - thumbZone.x;
    const dy = y - thumbZone.y;
    return dx * dx + dy * dy <= thumbRadius * thumbRadius;
  }

  function clampToViewport(x, y) {
    return {
      x: Math.max(0, Math.min(width, x)),
      y: Math.max(0, Math.min(height, y)),
    };
  }

  function relativeToViewport(clientX, clientY, rect) {
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  return {
    viewport: vp,
    thumbZone,
    inThumbZone,
    clampToViewport,
    relativeToViewport,
  };
}

/**
 * High-level terrain session: pack + queue + viewport.
 */
export async function createTerrainSession(options = {}) {
  const pack = await openTerrainPack(options.pack);
  const queue = createSyncQueue(options.queue);
  const viewport = createViewportHelper(options.viewport);

  return {
    pack,
    queue,
    viewport,
    async close() {
      await pack.close();
    },
  };
}

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  TERRAIN_DEFAULTS,
  openTerrainPack,
  createSyncQueue,
  createViewportHelper,
  createTerrainSession,
} from './mode-terrain.js';

const TEST_ROOT = resolve('.gev-test-terrain');

function cleanTestRoot() {
  if (existsSync(TEST_ROOT)) rmSync(TEST_ROOT, { recursive: true, force: true });
}

describe('mode-terrain', () => {
  beforeEach(cleanTestRoot);
  afterEach(cleanTestRoot);

  describe('TERRAIN_DEFAULTS', () => {
    test('exports frozen defaults with expected keys', () => {
      assert.ok(Object.isFrozen(TERRAIN_DEFAULTS));
      assert.equal(TERRAIN_DEFAULTS.packName, 'terrain-pack');
      assert.equal(TERRAIN_DEFAULTS.maxPackSizeMB, 200);
      assert.equal(TERRAIN_DEFAULTS.syncBatchSize, 50);
      assert.equal(TERRAIN_DEFAULTS.conflictStrategy, 'explicit');
      assert.ok(TERRAIN_DEFAULTS.viewport);
      assert.equal(TERRAIN_DEFAULTS.viewport.width, 390);
      assert.equal(TERRAIN_DEFAULTS.viewport.height, 600);
      assert.equal(TERRAIN_DEFAULTS.viewport.thumbRadius, 48);
    });
  });

  describe('openTerrainPack', () => {
    test('creates pack directory and index', async () => {
      const pack = await openTerrainPack({ root: TEST_ROOT, name: 'test-pack' });
      assert.ok(existsSync(join(TEST_ROOT, 'test-pack', 'index.json')));
      assert.equal(pack.index.name, 'test-pack');
      assert.equal(pack.index.version, 1);
      assert.ok(pack.index.createdAt);
      await pack.close();
    });

    test('adds and retrieves GeoJSON layer', async () => {
      const pack = await openTerrainPack({ root: TEST_ROOT });
      const geojson = {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { name: 'A' } },
          { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { name: 'B' } },
        ],
      };
      const stats = await pack.addLayer('points', geojson);
      assert.equal(stats.features, 2);
      assert.ok(stats.bytes > 0);

      const retrieved = await pack.getLayer('points');
      assert.deepEqual(retrieved, geojson);
      await pack.close();
    });

    test('removes layer and updates index', async () => {
      const pack = await openTerrainPack({ root: TEST_ROOT });
      await pack.addLayer('temp', { type: 'FeatureCollection', features: [] });
      const removed = await pack.removeLayer('temp');
      assert.equal(removed, true);
      const missing = await pack.getLayer('temp');
      assert.equal(missing, null);
      await pack.close();
    });

    test('sets and persists bounds', async () => {
      const pack = await openTerrainPack({ root: TEST_ROOT });
      const bounds = { minLon: -10, minLat: 40, maxLon: 10, maxLat: 50 };
      await pack.setBounds(bounds);
      assert.deepEqual(pack.index.bounds, bounds);
      await pack.close();
    });

    test('returns false when removing non-existent layer', async () => {
      const pack = await openTerrainPack({ root: TEST_ROOT });
      const removed = await pack.removeLayer('nonexistent');
      assert.equal(removed, false);
      await pack.close();
    });
  });

  describe('createSyncQueue', () => {
    test('enqueues operations and reads batch', () => {
      const queue = createSyncQueue({ root: TEST_ROOT, batchSize: 10 });
      const id1 = queue.enqueue({ type: 'create', entity: 'business', payload: { name: 'Shop' } });
      const id2 = queue.enqueue({ type: 'update', entity: 'note', payload: { id: 1, text: 'Updated' } });

      const batch = queue.readQueue(5);
      assert.equal(batch.length, 2);
      assert.equal(batch[0].id, id1);
      assert.equal(batch[1].id, id2);
      assert.equal(batch[0].type, 'create');
      assert.equal(batch[1].type, 'update');
    });

    test('removes processed operations from queue', () => {
      const queue = createSyncQueue({ root: TEST_ROOT });
      const id1 = queue.enqueue({ type: 'create', entity: 'business', payload: {} });
      const id2 = queue.enqueue({ type: 'delete', entity: 'media', payload: {} });

      queue.removeProcessed([id1]);
      const remaining = queue.readQueue(10);
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, id2);
    });

    test('logs conflicts and reads unresolved', () => {
      const queue = createSyncQueue({ root: TEST_ROOT, conflictStrategy: 'explicit' });
      const conflictId = queue.logConflict(
        { id: 1, name: 'Local' },
        { id: 1, name: 'Remote' },
        { entity: 'business' }
      );

      const conflicts = queue.readConflicts(true);
      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].id, conflictId);
      assert.equal(conflicts[0].resolved, false);
      assert.deepEqual(conflicts[0].local, { id: 1, name: 'Local' });
      assert.deepEqual(conflicts[0].remote, { id: 1, name: 'Remote' });
      assert.equal(conflicts[0].strategy, 'explicit');
    });

    test('marks conflict as resolved', () => {
      const queue = createSyncQueue({ root: TEST_ROOT });
      const conflictId = queue.logConflict({ v: 1 }, { v: 2 }, {});
      const ok = queue.markConflictResolved(conflictId, { merged: true });
      assert.equal(ok, true);

      const unresolved = queue.readConflicts(true);
      assert.equal(unresolved.length, 0);

      const all = queue.readConflicts(false);
      assert.equal(all.length, 1);
      assert.equal(all[0].resolved, true);
      assert.deepEqual(all[0].resolution, { merged: true });
      assert.ok(all[0].resolvedAt);
    });

    test('drain processes batch with handler and handles conflicts', async () => {
      const queue = createSyncQueue({ root: TEST_ROOT, batchSize: 2 });
      queue.enqueue({ type: 'create', entity: 'business', payload: { ok: true } });
      queue.enqueue({ type: 'update', entity: 'note', payload: { ok: true } });
      queue.enqueue({ type: 'delete', entity: 'media', payload: { fail: true } });

      let processed = 0;
      const count = await queue.drain(async (op) => {
        processed++;
        if (op.payload.fail) {
          const err = new Error('conflict');
          err.conflict = true;
          err.local = { v: 1 };
          err.remote = { v: 2 };
          throw err;
        }
      });

      assert.equal(count, 3);
      assert.equal(processed, 3);
      const remaining = queue.readQueue(10);
      assert.equal(remaining.length, 0);

      const conflicts = queue.readConflicts(true);
      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].context.operation.payload.fail, true);
    });

    test('retries failed operations up to 3 times then gives up', async () => {
      const queue = createSyncQueue({ root: TEST_ROOT, batchSize: 1 });
      queue.enqueue({ type: 'create', entity: 'business', payload: {} });

      let attempts = 0;
      await queue.drain(async () => {
        attempts++;
        const err = new Error('fail');
        err.conflict = false;
        throw err;
      });

      assert.equal(attempts, 3);
      const remaining = queue.readQueue(10);
      assert.equal(remaining.length, 0);
    });
  });

  describe('createViewportHelper', () => {
    test('returns viewport config and thumb zone for defaults', () => {
      const vp = createViewportHelper();
      assert.equal(vp.viewport.width, 390);
      assert.equal(vp.viewport.height, 600);
      assert.equal(vp.viewport.thumbRadius, 48);
      assert.equal(vp.thumbZone.radius, 48);
      assert.equal(vp.thumbZone.x, 390 - 48 - 16);
      assert.equal(vp.thumbZone.y, 600 - 48 - 16);
    });

    test('inThumbZone detects points inside and outside', () => {
      const vp = createViewportHelper({ width: 400, height: 600, thumbRadius: 50 });
      const cx = vp.thumbZone.x;
      const cy = vp.thumbZone.y;
      assert.equal(vp.inThumbZone(cx, cy), true);
      assert.equal(vp.inThumbZone(cx + 30, cy), true);
      assert.equal(vp.inThumbZone(cx + 60, cy), false);
      assert.equal(vp.inThumbZone(0, 0), false);
    });

    test('clampToViewport clamps coordinates to bounds', () => {
      const vp = createViewportHelper({ width: 400, height: 600 });
      assert.deepEqual(vp.clampToViewport(-10, -10), { x: 0, y: 0 });
      assert.deepEqual(vp.clampToViewport(500, 700), { x: 400, y: 600 });
      assert.deepEqual(vp.clampToViewport(200, 300), { x: 200, y: 300 });
    });

    test('relativeToViewport converts client coordinates', () => {
      const vp = createViewportHelper();
      const rect = { left: 100, top: 200 };
      assert.deepEqual(vp.relativeToViewport(150, 250, rect), { x: 50, y: 50 });
    });

    test('accepts custom viewport options', () => {
      const vp = createViewportHelper({ width: 320, height: 568, thumbRadius: 40 });
      assert.equal(vp.viewport.width, 320);
      assert.equal(vp.viewport.height, 568);
      assert.equal(vp.viewport.thumbRadius, 40);
      assert.equal(vp.thumbZone.radius, 40);
    });
  });

  describe('createTerrainSession', () => {
    test('creates session with pack, queue, and viewport', async () => {
      const session = await createTerrainSession({
        pack: { root: TEST_ROOT, name: 'session-pack' },
        queue: { root: TEST_ROOT, batchSize: 5 },
        viewport: { width: 375, height: 667 },
      });

      assert.ok(session.pack);
      assert.ok(session.queue);
      assert.ok(session.viewport);
      assert.equal(session.pack.index.name, 'session-pack');
      assert.equal(session.viewport.viewport.width, 375);
      assert.equal(session.viewport.viewport.height, 667);

      await session.pack.addLayer('test', { type: 'FeatureCollection', features: [] });
      session.queue.enqueue({ type: 'create', entity: 'business', payload: {} });

      await session.close();
      assert.ok(existsSync(join(TEST_ROOT, 'session-pack', 'index.json')));
    });

    test('close closes underlying pack store', async () => {
      const session = await createTerrainSession({ pack: { root: TEST_ROOT } });
      await session.close();
    });
  });
});

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FileStore, createStore } from './store.js';

describe('FileStore - durable queue with cursor persistence', () => {
  let basePath;

  beforeEach(async () => {
    basePath = path.join(process.cwd(), '.test-store-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    await fs.mkdir(basePath, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(basePath, { recursive: true, force: true });
  });

  test('enqueue writes items to disk', async () => {
    const store = await createStore(basePath);
    await store.enqueue('tasks', { id: 1, data: 'a' });
    await store.enqueue('tasks', { id: 2, data: 'b' });
    await store.close();

    const raw = await fs.readFile(path.join(basePath, 'tasks.jsonl'), 'utf8');
    const lines = raw.trim().split('\n').filter(Boolean);
    assert.equal(lines.length, 2);
    assert.deepEqual(JSON.parse(lines[0]), { id: 1, data: 'a' });
    assert.deepEqual(JSON.parse(lines[1]), { id: 2, data: 'b' });
  });

  test('dequeue returns item at cursor without advancing', async () => {
    const store = await createStore(basePath);
    await store.enqueue('tasks', { id: 1 });
    await store.enqueue('tasks', { id: 2 });

    const first = await store.dequeue('tasks');
    assert.deepEqual(first, { id: 1 });

    const again = await store.dequeue('tasks');
    assert.deepEqual(again, { id: 1 });

    await store.close();
  });

  test('ack advances cursor', async () => {
    const store = await createStore(basePath);
    await store.enqueue('tasks', { id: 1 });
    await store.enqueue('tasks', { id: 2 });

    await store.ack('tasks');
    let cursor = await store.getCursor('tasks');
    assert.equal(cursor, 1);

    const item = await store.dequeue('tasks');
    assert.deepEqual(item, { id: 2 });

    await store.close();
  });

  test('cursor persists across restarts', async () => {
    const store1 = await createStore(basePath);
    await store1.enqueue('tasks', { id: 1 });
    await store1.enqueue('tasks', { id: 2 });
    await store1.enqueue('tasks', { id: 3 });
    await store1.ack('tasks');
    await store1.ack('tasks');
    await store1.close();

    const store2 = await createStore(basePath);
    const cursor = await store2.getCursor('tasks');
    assert.equal(cursor, 2);

    const next = await store2.dequeue('tasks');
    assert.deepEqual(next, { id: 3 });

    await store2.close();
  });

  test('queue persists across restarts', async () => {
    const store1 = await createStore(basePath);
    await store1.enqueue('tasks', { id: 1 });
    await store1.enqueue('tasks', { id: 2 });
    await store1.close();

    const store2 = await createStore(basePath);
    const item = await store2.dequeue('tasks');
    assert.deepEqual(item, { id: 1 });

    await store2.close();
  });

  test('full resume: enqueue, ack, restart, continue from cursor', async () => {
    const store1 = await createStore(basePath);
    await store1.enqueue('work', { step: 'a' });
    await store1.enqueue('work', { step: 'b' });
    await store1.enqueue('work', { step: 'c' });

    const first = await store1.dequeue('work');
    assert.deepEqual(first, { step: 'a' });
    await store1.ack('work');

    const second = await store1.dequeue('work');
    assert.deepEqual(second, { step: 'b' });
    await store1.ack('work');

    await store1.close();

    const store2 = await createStore(basePath);
    const resumed = await store2.dequeue('work');
    assert.deepEqual(resumed, { step: 'c' });

    await store2.ack('work');
    const exhausted = await store2.dequeue('work');
    assert.equal(exhausted, null);

    await store2.close();
  });

  test('setCursor and getCursor roundtrip', async () => {
    const store = await createStore(basePath);
    await store.setCursor('custom', 42);
    const cursor = await store.getCursor('custom');
    assert.equal(cursor, 42);
    await store.close();
  });

  test('setCursor persists across restarts', async () => {
    const store1 = await createStore(basePath);
    await store1.setCursor('custom', 99);
    await store1.close();

    const store2 = await createStore(basePath);
    const cursor = await store2.getCursor('custom');
    assert.equal(cursor, 99);
    await store2.close();
  });

  test('multiple independent queues', async () => {
    const store = await createStore(basePath);
    await store.enqueue('queue-a', { v: 1 });
    await store.enqueue('queue-b', { v: 2 });
    await store.enqueue('queue-a', { v: 3 });

    const a1 = await store.dequeue('queue-a');
    assert.deepEqual(a1, { v: 1 });

    const b1 = await store.dequeue('queue-b');
    assert.deepEqual(b1, { v: 2 });

    await store.ack('queue-a');
    const a2 = await store.dequeue('queue-a');
    assert.deepEqual(a2, { v: 3 });

    await store.close();
  });

  test('empty queue returns null', async () => {
    const store = await createStore(basePath);
    const item = await store.dequeue('empty');
    assert.equal(item, null);
    await store.close();
  });

  test('ack on empty queue does not throw', async () => {
    const store = await createStore(basePath);
    await store.ack('empty');
    const cursor = await store.getCursor('empty');
    assert.equal(cursor, 1);
    await store.close();
  });
});

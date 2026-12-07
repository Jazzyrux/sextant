import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  ImportLockedError,
  acquireWriteLock,
  readWriteLock,
  withWriteLock,
  writeLockPath,
} from './writeLock.mjs';

const host = 'test-host';

function scratch(t) {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-lock-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, dbFile: join(directory, 'business.sqlite') };
}

test('the lock lives next to the database and names its owner', (t) => {
  const { dbFile } = scratch(t);
  const lock = acquireWriteLock({ dbFile, label: 'companieshouse', pid: 4242, host });
  t.after(() => lock.release());
  assert.equal(lock.path, writeLockPath(dbFile));
  assert.equal(lock.path, `${dbFile}.import.lock`);
  const holder = readWriteLock(lock.path);
  assert.equal(holder.pid, 4242);
  assert.equal(holder.host, host);
  assert.equal(holder.label, 'companieshouse');
  assert.equal(holder.db, dbFile);
  assert.ok(holder.at > 0);
});

test('a second live writer is refused instead of corrupting the import', (t) => {
  const { dbFile } = scratch(t);
  const first = acquireWriteLock({ dbFile, label: 'first', pid: process.pid, host });
  t.after(() => first.release());
  assert.throws(
    () => acquireWriteLock({ dbFile, label: 'second', pid: process.pid + 1, host }),
    (error) => {
      assert.equal(error.name, 'ImportLockedError');
      assert.equal(error.holder.label, 'first');
      assert.match(error.message, /Un seul écrivain par base SQLite/);
      return true;
    },
  );
  // The loser changed nothing: the winner still owns the file.
  assert.equal(readWriteLock(first.path).label, 'first');
});

test('a dead owner no longer blocks the next import', (t) => {
  const { dbFile } = scratch(t);
  const path = writeLockPath(dbFile);
  writeFileSync(
    path,
    JSON.stringify({
      pid: 2_147_483_646, // no such process on any supported platform
      host,
      at: Date.now(),
      label: 'crashed',
    }),
  );
  const lock = acquireWriteLock({ dbFile, label: 'recovered', pid: process.pid, host });
  t.after(() => lock.release());
  assert.equal(readWriteLock(path).label, 'recovered');
});

test('an expired heartbeat is stolen even when the pid is alive', (t) => {
  const { dbFile } = scratch(t);
  const path = writeLockPath(dbFile);
  writeFileSync(
    path,
    JSON.stringify({ pid: process.pid, host, at: Date.now() - 7 * 3600_000, label: 'stale' }),
  );
  const lock = acquireWriteLock({
    dbFile,
    label: 'fresh',
    pid: process.pid,
    host,
    ttlMs: 3600_000,
  });
  t.after(() => lock.release());
  assert.equal(readWriteLock(path).label, 'fresh');
});

test('refresh keeps a long import from looking abandoned, release removes only ours', (t) => {
  const { dbFile } = scratch(t);
  let clock = 1_000;
  const lock = acquireWriteLock({
    dbFile,
    pid: 77,
    host,
    label: 'long',
    now: () => clock,
    ttlMs: 60_000,
  });
  clock += 50_000;
  assert.equal(lock.refresh(), true);
  assert.equal(readWriteLock(lock.path).at, 51_000);
  assert.ok(lock.ageMs() === 0);

  // Somebody else's lock is never deleted by our release.
  writeFileSync(
    lock.path,
    JSON.stringify({ pid: 78, host, at: clock, label: 'other' }),
  );
  assert.equal(lock.release(), false);
  assert.equal(readWriteLock(lock.path).label, 'other');
});

test('withWriteLock releases the lock when the task throws', async (t) => {
  const { dbFile } = scratch(t);
  await assert.rejects(
    withWriteLock({ dbFile, label: 'boom', pid: 9, host }, async () => {
      throw new Error('import cassé');
    }),
    /import cassé/,
  );
  assert.equal(existsSync(writeLockPath(dbFile)), false);
  // And the lock can be taken again straight away.
  const again = acquireWriteLock({ dbFile, label: 'after', pid: 10, host });
  assert.equal(again.release(), true);
});

test('an unreadable lock file is treated as stale, not as a fatal error', (t) => {
  const { dbFile } = scratch(t);
  writeFileSync(writeLockPath(dbFile), '{not json');
  const lock = acquireWriteLock({ dbFile, label: 'repaired', pid: 11, host });
  t.after(() => lock.release());
  assert.equal(readWriteLock(lock.path).label, 'repaired');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  decryptDatabaseSnapshot,
  encryptDatabaseSnapshot,
} from './snapshots.js';

test('a SQLite snapshot is encrypted, consistent and restorable', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sextant-snapshot-'));
  const source = path.join(dir, 'business.sqlite');
  const encrypted = path.join(dir, 'business.sqlite.enc');
  const restored = path.join(dir, 'business-restored.sqlite');
  const keyFile = path.join(dir, 'data.key');
  const db = new DatabaseSync(source);
  db.exec('CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT)');
  db.prepare('INSERT INTO companies (name) VALUES (?)').run(
    'Grossiste secret Oslo',
  );
  db.close();

  const result = encryptDatabaseSnapshot({
    source,
    output: encrypted,
    env: {},
    keyFile,
  });
  assert.ok(result.bytes > 0);
  assert.equal(
    readFileSync(encrypted).includes(Buffer.from('Grossiste secret')),
    false,
  );

  decryptDatabaseSnapshot({
    source: encrypted,
    output: restored,
    env: {},
    keyFile,
  });
  const reopened = new DatabaseSync(restored, { readOnly: true });
  assert.equal(
    reopened.prepare('SELECT name FROM companies').get().name,
    'Grossiste secret Oslo',
  );
  reopened.close();
});

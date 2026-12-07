import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listBulkSources, recordBulkFile } from './bulkSources.js';

test('a server-side download is recorded where the importer reads it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sextant-bulk-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'files'), { recursive: true });
  const file = join(root, 'files', 'sirene.zip');
  writeFileSync(file, 'x');

  const record = recordBulkFile({
    root,
    id: 'sirene',
    label: 'SIRENE',
    country: 'FR',
    bytes: 1234,
    path: file,
    resolvedUrl: 'https://example.org/sirene.zip',
    importedRows: 42,
  });
  assert.equal(record.id, 'sirene');
  assert.equal(record.importedRows, 42);
  // Relative to the manifest root, so the folder can be moved as a whole.
  assert.equal(record.path, join('files', 'sirene.zip'));

  const listed = listBulkSources(root);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'sirene');
  assert.equal(listed[0].present, true);
  assert.equal(listed[0].bytes, 1234);

  // A second download of the same product updates the record instead of adding.
  recordBulkFile({ root, id: 'sirene', bytes: 2048, path: file });
  const again = listBulkSources(root);
  assert.equal(again.length, 1);
  assert.equal(again[0].bytes, 2048);
  assert.equal(again[0].label, 'SIRENE', 'the earlier label survives');
});

test('recording a file needs an id and a path', () => {
  assert.throws(() => recordBulkFile({ id: 'x' }), /id and a path/);
});

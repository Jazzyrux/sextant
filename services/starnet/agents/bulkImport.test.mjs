import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { openBusinessStore } from './store.js';
import { importArchive, parseDelimited, zipMembers } from './bulkImport.js';

/** A real ZIP (local headers + central directory) built from strings. */
function zipBuffer(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.from(content, 'utf8');
    const packed = deflateRawSync(data);
    const nameBuffer = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    locals.push(local, nameBuffer, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

test('zip members are read through the central directory', () => {
  const members = zipMembers(
    zipBuffer([
      ['firms.csv', 'name;city\nAlpha;Paris\n'],
      ['readme.txt', 'hello'],
    ]),
  );
  assert.deepEqual(
    members.map((member) => member.name),
    ['firms.csv', 'readme.txt'],
  );
  assert.equal(members[0].data.toString('utf8'), 'name;city\nAlpha;Paris\n');
});

test('a semicolon table with quotes parses into records', () => {
  const { rows, total } = parseDelimited(
    '\uFEFFnom;ville;pays\n"Boulangerie, Dupont";Lyon;FR\nCafé Rit;Nantes;FR\n',
  );
  assert.equal(total, 2);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].nom, 'Boulangerie, Dupont');
  assert.equal(rows[1].ville, 'Nantes');
});

test('a second import of the same archive merges instead of duplicating', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gev-bulk-dup-'));
  const file = join(root, 'archive.zip');
  writeFileSync(
    file,
    zipBuffer([
      ['firms.csv', 'name;city;country;siret\nAlpha SARL;Paris;FR;123\nBeta GmbH;Berlin;DE;456\nGamma;Lyon;FR;789\n'],
    ]),
  );
  const store = openBusinessStore({ file: ':memory:' });
  try {
    const first = await importArchive({
      file,
      store,
      loadId: 'file:first',
      source: 'bulk-a',
    });
    assert.equal(first.ok, true);
    assert.equal(first.written, 3);
    assert.equal(first.merged, 0);

    // The same companies published under another source key must land on the
    // rows that already exist, not beside them.
    const second = await importArchive({
      file,
      store,
      loadId: 'file:second',
      source: 'bulk-b',
    });
    assert.equal(second.ok, true);
    assert.equal(second.written, 3);
    assert.equal(second.merged, 3);
    assert.equal(store.count(), 3, 'no duplicate row was added');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('an archive imports its rows and reports progress on data_loads', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gev-bulk-'));
  const file = join(root, 'archive.zip');
  writeFileSync(
    file,
    zipBuffer([
      ['firms.csv', 'name;city;country;siret\nAlpha SARL;Paris;FR;123\nBeta GmbH;Berlin;DE;456\nGamma;Lyon;FR;789\n'],
      ['notes.txt', 'not a table'],
    ]),
  );
  const store = openBusinessStore({ file: ':memory:' });
  try {
    const result = await importArchive({
      file,
      store,
      loadId: 'file:test:import',
      source: 'bulk-test',
      batch: 2,
    });
    assert.equal(result.ok, true);
    assert.equal(result.total, 3);
    assert.equal(result.written, 3);
    assert.equal(store.count(), 3);
    const [load] = store.loads();
    assert.equal(load.unit, 'lignes');
    assert.equal(load.total, 3);
    assert.equal(load.extracted, 3);
    assert.equal(load.status, 'done');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

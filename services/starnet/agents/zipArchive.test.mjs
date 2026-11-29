import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import {
  isReadableZip,
  openZipEntry,
  readZipDirectory,
  readZipEntry,
  zipMembers,
} from './zipArchive.js';

/** A minimal ZIP writer: enough to exercise the reader, nothing more. */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data);
    const method = entry.method === 0 ? 0 : 8;
    const body = method === 8 ? deflateRawSync(raw) : raw;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += 30 + name.length + body.length;
  }
  const directory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, directory, end]);
}

function collect(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function archive(t, entries) {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-zip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'archive.zip');
  const buffer = buildZip(entries);
  writeFileSync(file, buffer);
  return { file, buffer, dir };
}

test('the directory lists stored and deflated members', (t) => {
  const { file } = archive(t, [
    { name: 'tables/companies.csv', data: 'id,name\n1,Acme\n', method: 8 },
    { name: 'readme.txt', data: 'hello', method: 0 },
  ]);
  const members = readZipDirectory(file);
  assert.deepEqual(
    members.map((member) => member.name),
    ['tables/companies.csv', 'readme.txt'],
  );
  assert.equal(members[0].size, Buffer.byteLength('id,name\n1,Acme\n'));
  assert.equal(members[1].method, 0);
});

test('a member streams back byte for byte', async (t) => {
  const text = 'id;name;city\n1;"Acme, Lyon";Lyon\n'.repeat(500);
  const { file } = archive(t, [{ name: 'data.csv', data: text, method: 8 }]);
  const { stream } = openZipEntry(file, 'data.csv');
  const bytes = await collect(stream);
  assert.equal(bytes.toString('utf8'), text);
});

test('a stored member needs no inflater', async (t) => {
  const { file } = archive(t, [{ name: 'a.txt', data: 'plain', method: 0 }]);
  const bytes = await collect(openZipEntry(file, 'a.txt').stream);
  assert.equal(bytes.toString('utf8'), 'plain');
});

test('an in-memory archive still decompresses through zipMembers', (t) => {
  const { buffer } = archive(t, [
    { name: 'x.csv', data: 'a,b\n1,2\n', method: 8 },
  ]);
  const members = zipMembers(buffer);
  assert.equal(members.length, 1);
  assert.equal(members[0].data.toString('utf8'), 'a,b\n1,2\n');
});

test('readZipEntry reads one member under a ceiling', (t) => {
  const { file } = archive(t, [{ name: 'x.csv', data: 'a,b\n1,2\n', method: 8 }]);
  assert.equal(readZipEntry(file, 'x.csv').toString('utf8'), 'a,b\n1,2\n');
  assert.throws(() => readZipEntry(file, 'x.csv', { maxBytes: 2 }), /plafond/);
});

test('a truncated file is refused, not guessed at', (t) => {
  const { file, buffer } = archive(t, [
    { name: 'x.csv', data: 'a,b\n', method: 8 },
  ]);
  writeFileSync(file, buffer.subarray(0, buffer.length - 40));
  assert.throws(() => readZipDirectory(file), /répertoire central/);
  assert.equal(isReadableZip(file), false);
  rmSync(file, { force: true });
  writeFileSync(file, buffer);
  assert.equal(isReadableZip(file), true);
});

test('an absent member names itself in the error', (t) => {
  const { file } = archive(t, [{ name: 'a.csv', data: 'x', method: 8 }]);
  assert.throws(() => openZipEntry(file, 'b.csv'), /membre absent/);
});

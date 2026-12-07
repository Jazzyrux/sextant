import assert from 'node:assert/strict';
import test from 'node:test';

import { csvField, csvLine } from './dbCopy.mjs';

const columns = [
  { name: 'id', pgType: 'text' },
  { name: 'employees', pgType: 'bigint' },
  { name: 'raw', pgType: 'bytea' },
  { name: 'name', pgType: 'text' },
];

test('a NULL is an empty unquoted field, an empty string stays quoted', () => {
  assert.equal(csvField(null, 'text'), '');
  assert.equal(csvField(undefined, 'text'), '');
  assert.equal(csvField('', 'text'), '""');
});

test('text is quoted and quotes are doubled, so commas and newlines cannot split a row', () => {
  assert.equal(csvField('ACME, Inc.', 'text'), '"ACME, Inc."');
  assert.equal(csvField('ligne 1\nligne 2', 'text'), '"ligne 1\nligne 2"');
  assert.equal(csvField('Il a dit "oui"', 'text'), '"Il a dit ""oui"""');
  assert.equal(csvField('ta\tb', 'text'), '"ta\tb"');
});

test('numbers are written bare, and non-finite ones become NULL', () => {
  assert.equal(csvField(42, 'bigint'), '42');
  assert.equal(csvField(0, 'bigint'), '0');
  assert.equal(csvField(12.5, 'double precision'), '12.5');
  assert.equal(csvField(Number.NaN, 'double precision'), '');
  assert.equal(csvField(Infinity, 'double precision'), '');
  assert.equal(csvField(7n, 'bigint'), '7');
});

test('a BLOB becomes the bytea hex form PostgreSQL reads', () => {
  assert.equal(csvField(Buffer.from('abc'), 'bytea'), '"\\x616263"');
  assert.equal(csvField(Buffer.alloc(0), 'bytea'), '"\\x"');
});

test('a full line follows the column order of the COPY statement', () => {
  assert.equal(
    csvLine({ id: 'a1', employees: 3, raw: null, name: 'ACME' }, columns),
    '"a1",3,,"ACME"',
  );
});

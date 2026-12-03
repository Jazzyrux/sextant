import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  resolveDataKey,
} from './crypto.js';

function tempKeyFile() {
  const dir = mkdtempSync(path.join(tmpdir(), 'sextant-crypto-'));
  return path.join(dir, 'data.key');
}

test('a local key is created once with mode 600 and reused', () => {
  const keyFile = tempKeyFile();
  const first = resolveDataKey({ env: {}, keyFile });
  const second = resolveDataKey({ env: {}, keyFile });
  assert.equal(first.length, 32);
  assert.deepEqual(first, second);
  assert.equal(statSync(keyFile).mode & 0o777, 0o600);
  assert.match(readFileSync(keyFile, 'utf8').trim(), /^[A-Za-z0-9+/]+=*$/);
});

test('AES-GCM round-trips and rejects a changed associated id', () => {
  const key = resolveDataKey({ env: {}, keyFile: tempKeyFile() });
  const envelope = encryptJson({ secret: 'Oslo' }, key, 'row-1');
  assert.deepEqual(decryptJson(envelope, key, 'row-1'), { secret: 'Oslo' });
  assert.throws(() => decryptJson(envelope, key, 'row-2'));
});

test('a tampered ciphertext or tag is refused', () => {
  const key = resolveDataKey({ env: {}, keyFile: tempKeyFile() });
  const envelope = encryptBytes(Buffer.from('payload'), key, 'row-1');
  const tampered = Buffer.from(envelope);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBytes(tampered, key, 'row-1'));
});

test('a missing key is explicit in read-only mode', () => {
  const keyFile = tempKeyFile();
  assert.throws(
    () => resolveDataKey({ env: {}, keyFile, create: false }),
    /Aucune clé de données locale/,
  );
});

test('GEV_DATA_KEY accepts 32-byte hex and rejects a short value', () => {
  const key = resolveDataKey({
    env: { GEV_DATA_KEY: 'ab'.repeat(32) },
    keyFile: tempKeyFile(),
  });
  assert.equal(key.length, 32);
  assert.throws(
    () =>
      resolveDataKey({ env: { GEV_DATA_KEY: 'abc' }, keyFile: tempKeyFile() }),
    /32 octets/,
  );
});

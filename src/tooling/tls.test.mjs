import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveTlsOptions } from '../../build/tls.js';

test('direct TLS is absent by default and requires both files', () => {
  assert.equal(resolveTlsOptions({}), null);
  assert.throws(
    () => resolveTlsOptions({ GEV_TLS_CERT_FILE: '/tmp/cert.pem' }),
    /TLS incomplet/,
  );
});

test('a complete certificate pair is loaded as buffers', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sextant-tls-'));
  const certFile = path.join(dir, 'cert.pem');
  const keyFile = path.join(dir, 'key.pem');
  writeFileSync(certFile, 'certificate-fixture');
  writeFileSync(keyFile, 'key-fixture');
  try {
    const tls = resolveTlsOptions({
      GEV_TLS_CERT_FILE: certFile,
      GEV_TLS_KEY_FILE: keyFile,
    });
    assert.equal(tls.cert.toString(), 'certificate-fixture');
    assert.equal(tls.key.toString(), 'key-fixture');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unreadable certificate pair fails without exposing its path', () => {
  assert.throws(
    () =>
      resolveTlsOptions({
        GEV_TLS_CERT_FILE: '/definitely/missing/cert.pem',
        GEV_TLS_KEY_FILE: '/definitely/missing/key.pem',
      }),
    (error) =>
      error.code === 'TLS_CONFIG' &&
      !String(error.message).includes('definitely'),
  );
});

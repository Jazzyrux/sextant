import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  hashPassword,
  verifyPassword,
  resolvePublicAccessConfig,
} from './publicAccess.js';

import { parseMessage } from './mailMessage.js';
const CLI = resolve('scripts/change-public-password.mjs');
const AUTH_KEYS = [
  'GEV_PUBLIC_ACCESS',
  'GEV_AUTH_USER',
  'GEV_AUTH_PASSWORD_HASH',
  'GEV_PUBLIC_ORIGIN',
  'GEV_TRUST_PROXY_TLS',
  'HOST',
  'GEV_TLS_CERT_FILE',
  'GEV_TLS_KEY_FILE',
];
const FROM = 'sextant-test@example.invalid';
const TO = 'operator-test@example.invalid';

function runCli(args, input) {
  const env = { ...process.env };
  for (const key of AUTH_KEYS) delete env[key];
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: process.cwd(),
    input,
    encoding: 'utf8',
    env,
    timeout: 60_000,
    windowsHide: true,
  });
}

function hashInEnv(text) {
  const match = /^\s*(?:export\s+)?GEV_AUTH_PASSWORD_HASH\s*=\s*(.+)$/m.exec(
    text,
  );
  assert.ok(match, 'the env file carries a password hash');
  return match[1].trim();
}

function envText(hash) {
  return [
    'GEV_PUBLIC_ACCESS=1',
    'GEV_AUTH_USER=operator-test',
    `GEV_AUTH_PASSWORD_HASH=${hash}`,
    'GEV_PUBLIC_ORIGIN=https://sextant.test',
    'GEV_TRUST_PROXY_TLS=1',
    'HOST=127.0.0.1',
    `GEV_PASSWORD_NOTIFY_FROM=${FROM}`,
    `GEV_PASSWORD_NOTIFY_TO=${TO}`,
    '',
  ].join('\n');
}

test('the operator command changes the hash and captures a real notification', () => {
  const root = mkdtempSync(join(tmpdir(), 'sextant-password-'));
  const envPath = join(root, 'test.env');
  const captureDir = join(root, 'capture');
  const oldPassword = 'old-test-password-123';
  const newPassword = 'new-test-password-456';
  try {
    writeFileSync(envPath, envText(hashPassword(oldPassword)), { mode: 0o600 });
    const result = runCli(
      ['--env-file', envPath, '--capture-dir', captureDir],
      `${oldPassword}\n${newPassword}\n`,
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const receipt = JSON.parse(result.stdout);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.passwordChanged, true);
    assert.equal(receipt.verified.direct, true);
    assert.equal(receipt.verified.freshProcess, true);
    assert.equal(receipt.verified.previousPasswordRejected, true);
    assert.equal(receipt.verified.publicAccessEnabled, true);
    assert.equal(receipt.notification.ok, true);
    assert.equal(receipt.notification.transport, 'file');

    const persisted = readFileSync(envPath, 'utf8');
    const persistedHash = hashInEnv(persisted);
    assert.equal(verifyPassword(newPassword, persistedHash), true);
    assert.equal(verifyPassword(oldPassword, persistedHash), false);
    const config = resolvePublicAccessConfig({
      GEV_PUBLIC_ACCESS: '1',
      GEV_AUTH_USER: 'operator-test',
      GEV_AUTH_PASSWORD_HASH: persistedHash,
      GEV_PUBLIC_ORIGIN: 'https://sextant.test',
      GEV_TRUST_PROXY_TLS: '1',
      HOST: '127.0.0.1',
    });
    assert.equal(config.enabled, true);

    const captured = JSON.parse(
      readFileSync(receipt.notification.jsonPath, 'utf8'),
    );
    assert.equal(captured.transport, 'file');
    assert.equal(captured.envelopeFrom, FROM);
    assert.equal(captured.envelopeTo, TO);
    assert.equal(captured.subject, '[Sextant] Mot de passe d’accès modifié');
    assert.ok(Number.isFinite(Date.parse(captured.date)));
    assert.match(captured.body, /a été modifié le \d{4}-\d{2}-\d{2}T/);
    assert.ok(captured.bytes > 0);

    const emlBytes = readFileSync(captured.emlPath);
    const parsed = parseMessage(emlBytes);
    // Les octets écrits sur disque portent bien ces en-têtes, indépendamment du parseur.
    assert.match(emlBytes.toString('utf8'), /^From: Sextant <sextant-test@example\.invalid>$/m);
    assert.match(
      parsed.headers.from,
      /Sextant <sextant-test@example\.invalid>/,
    );
    assert.equal(parsed.headers.to, TO);
    assert.equal(parsed.headers.subject, captured.subject);
    assert.equal(parsed.headers.date, captured.date);
    assert.match(parsed.text, /mot de passe d’accès propriétaire Sextant/i);
    assert.match(parsed.text, /ancien hash GEV_AUTH_PASSWORD_HASH/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a wrong current password is rejected before any write or notification', () => {
  const root = mkdtempSync(join(tmpdir(), 'sextant-password-wrong-'));
  const envPath = join(root, 'test.env');
  const captureDir = join(root, 'capture');
  try {
    writeFileSync(envPath, envText(hashPassword('current-test-password-123')), {
      mode: 0o600,
    });
    const before = readFileSync(envPath, 'utf8');
    const result = runCli(
      ['--env-file', envPath, '--capture-dir', captureDir],
      'not-the-current-password\nanother-test-password-789\n',
    );
    assert.notEqual(result.status, 0);
    const failure = JSON.parse(result.stderr);
    assert.equal(failure.ok, false);
    assert.equal(failure.passwordChanged, false);
    assert.equal(failure.notificationSent, false);
    assert.match(failure.error, /Mot de passe actuel refusé/);
    assert.equal(readFileSync(envPath, 'utf8'), before);
    assert.equal(existsSync(captureDir), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

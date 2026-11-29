import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createConnectionVault,
  validateConnectionValues,
} from './connectionVault.js';

// Windows has no POSIX mode bits: chmod only toggles the read-only flag, so
// stat reports 0666 there whatever the vault asks for. The 0600 guarantee is
// asserted where the kernel can express it; encryption at rest is checked on
// every platform.
const POSIX_MODES = process.platform !== 'win32';

function removeFixture(dir) {
  // A SQLite database that was just written can stay briefly held open by the
  // Windows indexer or an antivirus scan; rmSync retries EPERM by design.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function options() {
  const dir = mkdtempSync(path.join(tmpdir(), 'sextant-connections-'));
  return {
    dir,
    file: path.join(dir, 'connections.sqlite'),
    keyFile: path.join(dir, 'connections.key'),
    env: {},
  };
}

test('connection secrets are encrypted at rest and never appear in metadata', () => {
  const fixture = options();
  try {
    const vault = createConnectionVault(fixture);
    assert.equal(vault.keyStatus().configured, false);
    assert.equal(vault.list().length, 0);

    const secret = 'sk_live_connection_vault_secret';
    const metadata = vault.write('stripe', 'payment', {
      STRIPE_SECRET_KEY: secret,
      STRIPE_PRICE_SOLO: 'price_solo',
    });
    assert.equal(metadata.provider, 'stripe');
    assert.deepEqual(metadata.fields, [
      'STRIPE_PRICE_SOLO',
      'STRIPE_SECRET_KEY',
    ]);
    assert.equal(JSON.stringify(metadata).includes(secret), false);
    assert.equal(JSON.stringify(vault.list()).includes(secret), false);
    assert.equal(JSON.stringify(vault.keyStatus()).includes(secret), false);

    const rawDb = readFileSync(fixture.file);
    assert.equal(rawDb.includes(Buffer.from(secret)), false);
    if (POSIX_MODES) {
      assert.equal(statSync(fixture.file).mode & 0o777, 0o600);
      assert.equal(statSync(fixture.keyFile).mode & 0o777, 0o600);
    }
    assert.equal(vault.keyStatus().configured, true);

    assert.deepEqual(vault.read('stripe').values, {
      STRIPE_PRICE_SOLO: 'price_solo',
      STRIPE_SECRET_KEY: secret,
    });
    vault.close();

    const reopened = createConnectionVault(fixture);
    assert.equal(reopened.read('stripe').values.STRIPE_SECRET_KEY, secret);
    assert.equal(reopened.list()[0].fields.length, 2);
    reopened.close();
  } finally {
    removeFixture(fixture.dir);
  }
});

test('rotation keeps the provider record while clearing the previous test', () => {
  const fixture = options();
  try {
    const vault = createConnectionVault(fixture);
    vault.write('hubspot', 'connector', {
      HUBSPOT_PRIVATE_APP_TOKEN: 'first-token',
    });
    vault.recordTest('hubspot', {
      ok: false,
      detail: 'HTTP 401',
      checkedAt: 1234,
    });
    assert.equal(vault.metadata('hubspot').testOk, false);
    const updated = vault.write('hubspot', 'connector', {
      HUBSPOT_PRIVATE_APP_TOKEN: 'second-token',
    });
    assert.equal(updated.revision, 2);
    assert.equal(updated.testedAt, null);
    assert.equal(updated.testOk, null);
    assert.equal(
      vault.read('hubspot').values.HUBSPOT_PRIVATE_APP_TOKEN,
      'second-token',
    );
    vault.close();
  } finally {
    removeFixture(fixture.dir);
  }
});

test('the ciphertext is bound to its provider id', () => {
  const fixture = options();
  try {
    const vault = createConnectionVault(fixture);
    vault.write('stripe', 'payment', { STRIPE_SECRET_KEY: 'sk_bound' });
    assert.equal(vault.read('stripe').values.STRIPE_SECRET_KEY, 'sk_bound');
    vault.close();

    // Copy the row to another provider: the associated data no longer matches.
    const raw = new DatabaseSync(fixture.file);
    raw
      .prepare(
        "UPDATE connections SET provider = 'hubspot' WHERE provider = 'stripe'",
      )
      .run();
    raw.close();

    const moved = createConnectionVault(fixture);
    assert.throws(() => moved.read('hubspot'), /déchiffrer/);
    assert.equal(moved.remove('hubspot'), true);
    assert.equal(moved.read('hubspot'), null);
    moved.close();
  } finally {
    removeFixture(fixture.dir);
  }
});

test('invalid payloads and empty values are refused before encryption', () => {
  assert.throws(() => validateConnectionValues(null), /objet/);
  assert.throws(() => validateConnectionValues({}), /Aucune valeur/);
  assert.throws(
    () => validateConnectionValues({ 'bad-name': 'x' }),
    /invalide/,
  );
  assert.throws(
    () => validateConnectionValues({ HUBSPOT_PRIVATE_APP_TOKEN: '  ' }),
    /vide/,
  );
  assert.throws(
    () =>
      validateConnectionValues({ HUBSPOT_PRIVATE_APP_TOKEN: 'line\nbreak' }),
    /contrôle/,
  );
  assert.deepEqual(
    validateConnectionValues({ HUBSPOT_PRIVATE_APP_TOKEN: '  token-value  ' }),
    { HUBSPOT_PRIVATE_APP_TOKEN: 'token-value' },
  );
});

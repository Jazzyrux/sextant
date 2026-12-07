import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  dataKeyStatus,
  decryptJson,
  encryptJson,
  resolveDataKey,
} from '../vectors/crypto.js';

/**
 * Encrypted, write-only store for the owner's external connections.
 *
 * This is deliberately separate from `.env`: the encrypted payload lives in a
 * local SQLite database, while the AES-256-GCM key lives in a 0600 file under
 * `.gev`.  A database copy or a repository backup therefore never contains a
 * usable key or a plaintext secret.
 *
 * Every value is encrypted as one JSON object, with the provider id as
 * associated data so a ciphertext copied to another provider cannot decrypt.
 * Only provider metadata, field names and the last test result remain readable.
 */

const DB_DEFAULT = '.gev/connections.sqlite';
const KEY_FILE_DEFAULT = '.gev/connections.key';
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const FIELD_PATTERN = /^[A-Z][A-Z0-9_]{0,79}$/;
const MAX_VALUE_BYTES = 8 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024;
const MAX_FIELDS = 32;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS connections (
  provider     TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  fields       TEXT NOT NULL,
  ciphertext   BLOB NOT NULL,
  revision     INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  tested_at    INTEGER,
  test_ok      INTEGER,
  test_detail  TEXT
);
`;

function vaultError(message, code) {
  return Object.assign(new Error(message), { code });
}

function resolveOptions({
  env = process.env,
  file = env.GEV_CONNECTIONS_DB || DB_DEFAULT,
  keyFile = env.GEV_CONNECTIONS_KEY_FILE || KEY_FILE_DEFAULT,
} = {}) {
  return {
    file: resolve(file),
    keyFile: resolve(keyFile),
  };
}

function keyEnvironment(keyFile, sourceEnv) {
  return {
    ...sourceEnv,
    // A dedicated key wins. A configured GEV_DATA_KEY must not silently open
    // the payment vault with the vector-store key.
    GEV_DATA_KEY: sourceEnv.GEV_CONNECTIONS_KEY || '',
    GEV_DATA_KEY_FILE: keyFile,
  };
}

function ensurePrivateDirectory(path) {
  const directory = dirname(path);
  const existed = existsSync(directory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (existed) return;
  try {
    // Only harden the directory this vault just created. Never chmod an
    // operator-provided parent such as /var/lib or a shared data directory.
    chmodSync(directory, 0o700);
  } catch {
    // A read-only or foreign-owned directory is still usable; the database
    // and key files carry their own 0600 protection.
  }
}

function hardenFile(path) {
  try {
    chmodSync(path, 0o600);
  } catch {
    // Windows ACLs, a read-only volume or a foreign owner: encryption is still
    // the primary protection; the caller never receives a path.
  }
}

function parseFields(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((name) => FIELD_PATTERN.test(name))
      : [];
  } catch {
    return [];
  }
}

function publicMetadata(row) {
  if (!row) return null;
  return {
    provider: row.provider,
    kind: row.kind,
    fields: parseFields(row.fields),
    revision: Number(row.revision) || 1,
    createdAt: Number(row.created_at) || null,
    updatedAt: Number(row.updated_at) || null,
    testedAt: Number(row.tested_at) || null,
    testOk: row.test_ok === null ? null : Boolean(row.test_ok),
    testDetail: row.test_detail || null,
  };
}

/** Validate and normalize one provider's secret payload. */
export function validateConnectionValues(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values))
    throw vaultError(
      'Les valeurs de connexion doivent être un objet.',
      'INVALID_VALUES',
    );
  const entries = Object.entries(values);
  if (!entries.length)
    throw vaultError('Aucune valeur de connexion fournie.', 'EMPTY_VALUES');
  if (entries.length > MAX_FIELDS)
    throw vaultError('Trop de champs pour une connexion.', 'TOO_MANY_FIELDS');
  const normalized = {};
  let total = 0;
  for (const [name, raw] of entries) {
    if (!FIELD_PATTERN.test(name))
      throw vaultError(`Nom de champ invalide : ${name}`, 'INVALID_FIELD');
    if (typeof raw !== 'string')
      throw vaultError(`${name} doit être une chaîne.`, 'INVALID_VALUE_TYPE');
    const value = raw.trim();
    if (!value) throw vaultError(`${name} est vide.`, 'EMPTY_VALUE');
    if (/[\u0000-\u001f\u007f]/.test(value))
      throw vaultError(
        `${name} contient un caractère de contrôle.`,
        'INVALID_VALUE',
      );
    const bytes = Buffer.byteLength(value, 'utf8');
    if (bytes > MAX_VALUE_BYTES)
      throw vaultError(`${name} dépasse la taille maximale.`, 'VALUE_TOO_LONG');
    total += bytes;
    normalized[name] = value;
  }
  if (total > MAX_TOTAL_BYTES)
    throw vaultError(
      'Le total des valeurs dépasse la taille maximale.',
      'VALUES_TOO_LONG',
    );
  return normalized;
}

export function validateProviderId(provider) {
  if (!PROVIDER_PATTERN.test(String(provider || '')))
    throw vaultError(
      'Identifiant de fournisseur invalide.',
      'INVALID_PROVIDER',
    );
  return String(provider);
}

/**
 * Open the vault. The database is private to the current OS account; only
 * ciphertext and metadata are stored in it.
 */
export function createConnectionVault(options = {}) {
  const { file, keyFile } = resolveOptions(options);
  const env = options.env || process.env;
  ensurePrivateDirectory(file);
  const db = new DatabaseSync(file);
  hardenFile(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(SCHEMA);

  const getRow = db.prepare('SELECT * FROM connections WHERE provider = ?');
  const allRows = db.prepare('SELECT * FROM connections ORDER BY provider');
  const removeRow = db.prepare('DELETE FROM connections WHERE provider = ?');
  const saveRow = db.prepare(`
    INSERT INTO connections (
      provider, kind, fields, ciphertext, revision, created_at, updated_at,
      tested_at, test_ok, test_detail
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
    ON CONFLICT (provider) DO UPDATE SET
      kind = excluded.kind,
      fields = excluded.fields,
      ciphertext = excluded.ciphertext,
      revision = connections.revision + 1,
      updated_at = excluded.updated_at,
      tested_at = NULL,
      test_ok = NULL,
      test_detail = NULL
  `);
  const saveTest = db.prepare(`
    UPDATE connections
    SET tested_at = ?, test_ok = ?, test_detail = ?
    WHERE provider = ?
  `);

  function dataKey({ create }) {
    const keyEnv = keyEnvironment(keyFile, env);
    return resolveDataKey({ env: keyEnv, keyFile, create });
  }

  return {
    file,
    keyFile,
    keyStatus() {
      const keyEnv = keyEnvironment(keyFile, env);
      return dataKeyStatus({ env: keyEnv, keyFile });
    },
    list() {
      return allRows.all().map(publicMetadata);
    },
    metadata(provider) {
      return publicMetadata(getRow.get(validateProviderId(provider)));
    },
    read(provider) {
      const row = getRow.get(validateProviderId(provider));
      if (!row) return null;
      let values;
      try {
        values = decryptJson(
          row.ciphertext,
          dataKey({ create: false }),
          row.provider,
        );
      } catch {
        throw vaultError(
          'Le coffre ne peut pas déchiffrer cette connexion ; la clé locale a peut-être changé.',
          'VAULT_DECRYPT_FAILED',
        );
      }
      return { ...publicMetadata(row), values };
    },
    write(provider, kind, values) {
      const id = validateProviderId(provider);
      const normalized = validateConnectionValues(values);
      const fields = Object.keys(normalized).sort();
      const at = Date.now();
      const ciphertext = encryptJson(normalized, dataKey({ create: true }), id);
      saveRow.run(
        id,
        String(kind),
        JSON.stringify(fields),
        ciphertext,
        1,
        at,
        at,
      );
      return publicMetadata(getRow.get(id));
    },
    recordTest(provider, result) {
      saveTest.run(
        result?.checkedAt || Date.now(),
        result?.ok ? 1 : 0,
        String(result?.detail || '').slice(0, 300) || null,
        validateProviderId(provider),
      );
      return publicMetadata(getRow.get(provider));
    },
    remove(provider) {
      return removeRow.run(validateProviderId(provider)).changes > 0;
    },
    close() {
      db.close();
    },
  };
}

/**
 * Readable values for server-side adapters. A missing vault, key or row is an
 * empty object: billing can fall back to its legacy environment configuration,
 * but an admin request uses `read()` so it can report a real decryption error.
 */
export function connectionValues(provider, options = {}) {
  let vault;
  try {
    vault = createConnectionVault(options);
    return vault.read(provider)?.values || {};
  } catch {
    return {};
  } finally {
    vault?.close();
  }
}

/**
 * Decrypt every stored provider once, for a connector catalog or a platform
 * registry. A corrupt row is skipped; it must not take the whole catalog down.
 */
export function allConnectionValues(options = {}) {
  let vault;
  try {
    vault = createConnectionVault(options);
    const values = {};
    for (const row of vault.list()) {
      try {
        const connection = vault.read(row.provider);
        if (connection) values[row.provider] = connection.values;
      } catch {
        // The admin screen reports a broken row; catalogs simply omit it.
      }
    }
    return values;
  } catch {
    return {};
  } finally {
    vault?.close();
  }
}

/**
 * Prefer the encrypted vault over environment values for the payment provider.
 * Explicit `env` objects in tests do not touch the vault.
 */
export function paymentValues(env = process.env) {
  if (env !== process.env) return {};
  return connectionValues('stripe');
}

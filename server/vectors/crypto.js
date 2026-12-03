import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/**
 * AES-256-GCM envelopes for local data at rest.
 *
 * The key is deliberately stored outside the tracked repository:
 *   `GEV_DATA_KEY` (base64 or hex, 32 bytes) or `.gev/data.key` (base64, 0600).
 *
 * An envelope is `GVE1 | IV (12) | GCM tag (16) | ciphertext`. The optional
 * associated data binds a payload to its row id, so a copied ciphertext cannot
 * silently replace another record.
 */

const MAGIC = Buffer.from('GVE1', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export const DATA_KEY_FILE_DEFAULT = '.gev/data.key';

function decodeKey(value) {
  const text = String(value || '').trim();
  const hex = /^(?:hex:)?[0-9a-fA-F]{64}$/.test(text)
    ? text.replace(/^hex:/, '')
    : null;
  const base64 = /^base64:/.test(text) ? text.slice(7) : text;
  const key = hex ? Buffer.from(hex, 'hex') : Buffer.from(base64, 'base64');
  if (key.length !== KEY_BYTES)
    throw Object.assign(
      new Error(
        'La clé de données doit faire 32 octets (64 caractères hex ou base64).',
      ),
      { code: 'DATA_KEY_INVALID' },
    );
  return key;
}

/**
 * Load the local data key, creating `.gev/data.key` on first use.
 *
 * `create: false` is the read-only mode: a missing key is an explicit error,
 * never a newly generated key that would make old ciphertext unreadable.
 */
export function resolveDataKey({
  env = process.env,
  keyFile = env.GEV_DATA_KEY_FILE || DATA_KEY_FILE_DEFAULT,
  create = true,
} = {}) {
  if (env.GEV_DATA_KEY) return decodeKey(env.GEV_DATA_KEY);
  if (existsSync(keyFile)) {
    const key = decodeKey(readFileSync(keyFile, 'utf8'));
    try {
      chmodSync(keyFile, 0o600);
    } catch {
      // A read-only or foreign-owned key file is still usable; do not hide it.
    }
    return key;
  }
  if (!create)
    throw Object.assign(
      new Error(
        'Aucune clé de données locale. Définissez GEV_DATA_KEY ou créez .gev/data.key.',
      ),
      { code: 'DATA_KEY_MISSING' },
    );

  mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  const generated = randomBytes(KEY_BYTES);
  try {
    const fd = openSync(keyFile, 'wx', 0o600);
    try {
      writeFileSync(fd, `${generated.toString('base64')}\n`);
    } finally {
      closeSync(fd);
    }
    chmodSync(keyFile, 0o600);
    return generated;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    // Another process won the creation race; read its key, never overwrite it.
    return decodeKey(readFileSync(keyFile, 'utf8'));
  }
}

/** Encrypt arbitrary bytes with AES-256-GCM. */
export function encryptBytes(plain, key, associatedData = '') {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES)
    throw new Error('Clé AES-256 invalide.');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(associatedData)));
  const body = Buffer.concat([
    cipher.update(Buffer.from(plain)),
    cipher.final(),
  ]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/** Decrypt an envelope produced by encryptBytes. */
export function decryptBytes(envelope, key, associatedData = '') {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES)
    throw new Error('Clé AES-256 invalide.');
  const buffer = Buffer.from(envelope || []);
  if (
    buffer.length < MAGIC.length + IV_BYTES + TAG_BYTES ||
    !buffer.subarray(0, MAGIC.length).equals(MAGIC)
  )
    throw Object.assign(new Error('Enveloppe chiffrée invalide.'), {
      code: 'CIPHERTEXT_INVALID',
    });
  const iv = buffer.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const tagStart = MAGIC.length + IV_BYTES;
  const tag = buffer.subarray(tagStart, tagStart + TAG_BYTES);
  const body = buffer.subarray(tagStart + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(String(associatedData)));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

export function encryptJson(value, key, associatedData = '') {
  return encryptBytes(
    Buffer.from(JSON.stringify(value), 'utf8'),
    key,
    associatedData,
  );
}

export function decryptJson(envelope, key, associatedData = '') {
  return JSON.parse(
    decryptBytes(envelope, key, associatedData).toString('utf8'),
  );
}

/** Describe key availability without ever returning the key. */
export function dataKeyStatus({
  env = process.env,
  keyFile = env.GEV_DATA_KEY_FILE || DATA_KEY_FILE_DEFAULT,
} = {}) {
  if (env.GEV_DATA_KEY)
    return { configured: true, source: 'environment', file: keyFile };
  return {
    configured: existsSync(keyFile),
    source: existsSync(keyFile) ? 'file' : null,
    file: keyFile,
  };
}

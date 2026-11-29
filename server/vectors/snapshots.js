import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decryptBytes, encryptBytes, resolveDataKey } from './crypto.js';

/**
 * Consistent, encrypted snapshots of the existing local SQLite databases.
 *
 * SQLite here is the stock Node codec: it has no page-level encryption. These
 * helpers do not pretend otherwise. They produce an encrypted copy while the
 * database can stay open: VACUUM INTO first creates a consistent plaintext
 * snapshot in a private temporary file, which is immediately encrypted with
 * AES-256-GCM and deleted. The original database is never modified.
 */

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function keyFor({ env, key, keyFile }) {
  return key || resolveDataKey({ env, keyFile });
}

export function encryptDatabaseSnapshot({
  source,
  output,
  env = process.env,
  key = null,
  keyFile = env.GEV_DATA_KEY_FILE || '.gev/data.key',
} = {}) {
  if (!source || !output) throw new Error('source et output sont requis.');
  const dataKey = keyFor({ env, key, keyFile });
  mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });
  const temporary = path.join(
    path.dirname(output),
    `.${path.basename(output)}.${process.pid}.${Date.now()}.tmp.sqlite`,
  );
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.exec(`VACUUM INTO ${sqlString(temporary)}`);
  } finally {
    db.close();
  }
  try {
    const plaintext = readFileSync(temporary);
    const envelope = encryptBytes(plaintext, dataKey, path.basename(output));
    writeFileSync(output, envelope, { mode: 0o600 });
    chmodSync(output, 0o600);
    return {
      source,
      output,
      bytes: plaintext.length,
      sha256: createHash('sha256').update(plaintext).digest('hex'),
    };
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function decryptDatabaseSnapshot({
  source,
  output,
  env = process.env,
  key = null,
  keyFile = env.GEV_DATA_KEY_FILE || '.gev/data.key',
} = {}) {
  if (!source || !output) throw new Error('source et output sont requis.');
  const dataKey = keyFor({ env, key, keyFile });
  const plaintext = decryptBytes(
    readFileSync(source),
    dataKey,
    path.basename(source),
  );
  mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });
  writeFileSync(output, plaintext, { mode: 0o600 });
  chmodSync(output, 0o600);
  return {
    source,
    output,
    bytes: plaintext.length,
    sha256: createHash('sha256').update(plaintext).digest('hex'),
  };
}

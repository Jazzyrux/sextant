import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decryptJson, encryptJson, resolveDataKey } from './crypto.js';

/**
 * A small local vector store.
 *
 * Only the row id, its source bucket, dimension and timestamps are plaintext.
 * The title, source id, text, metadata and vector are encrypted as one
 * AES-256-GCM payload. Search decrypts candidate rows in memory and ranks by
 * cosine; this is intentionally a bounded local store, not a replacement for a
 * large ANN index.
 */

const MAX_SOURCE = 80;
const MAX_SOURCE_ID = 512;
const MAX_TITLE = 300;
const MAX_TEXT = 100_000;
const MAX_LIMIT = 50;

function digest(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function idFor(source, sourceId, text) {
  const stable = sourceId ? String(sourceId) : digest(text).slice(0, 40);
  return `${source.slice(0, 24)}:${digest(`${source}\u0000${stable}`).slice(0, 32)}`;
}

function cosine(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return 0;
  if (!left.length || left.length !== right.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = Number(left[index]);
    const b = Number(right[index]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (!leftNorm || !rightNorm) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

export function openVectorStore({
  env = process.env,
  file = env.GEV_VECTOR_DB || '.gev/vectors.sqlite',
  keyFile = env.GEV_DATA_KEY_FILE || '.gev/data.key',
  key = null,
} = {}) {
  const memory = file === ':memory:';
  if (!memory) mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const dataKey =
    key || (memory ? randomBytes(32) : resolveDataKey({ env, keyFile }));
  if (!Buffer.isBuffer(dataKey) || dataKey.length !== 32)
    throw new Error('Clé de données AES-256 invalide.');

  const db = new DatabaseSync(file);
  if (!memory) db.exec('PRAGMA journal_mode = WAL');
  if (!memory) {
    // SQLite creates its file with the process umask; this store owns its
    // permissions explicitly so a permissive shell cannot expose rows.
    for (const suffix of ['', '-wal', '-shm'])
      if (existsSync(`${file}${suffix}`))
        try {
          chmodSync(`${file}${suffix}`, 0o600);
        } catch {
          // Best effort: a filesystem without chmod support still works.
        }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS vector_documents (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      dimensions INTEGER NOT NULL,
      payload BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vector_documents_source
      ON vector_documents (source);
  `);

  const upsertStatement = db.prepare(`
    INSERT INTO vector_documents
      (id, source, dimensions, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      source = excluded.source,
      dimensions = excluded.dimensions,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const getStatement = db.prepare(
    'SELECT id, source, dimensions, payload FROM vector_documents WHERE id = ?',
  );
  const allStatement = db.prepare(
    'SELECT id, source, dimensions, payload FROM vector_documents',
  );
  const bySourceStatement = db.prepare(
    'SELECT id, source, dimensions, payload FROM vector_documents WHERE source = ?',
  );
  const deleteStatement = db.prepare(
    'DELETE FROM vector_documents WHERE id = ?',
  );

  function decodeRow(row) {
    const payload = decryptJson(row.payload, dataKey, row.id);
    if (!Array.isArray(payload.vector))
      throw Object.assign(new Error('Payload vectoriel invalide.'), {
        code: 'VECTOR_PAYLOAD_INVALID',
      });
    return {
      id: row.id,
      source: row.source,
      sourceId: payload.sourceId ?? null,
      title: payload.title ?? '',
      text: payload.text ?? '',
      metadata: payload.metadata ?? null,
      vector: payload.vector,
      dimensions: row.dimensions,
    };
  }

  function upsert(input = {}) {
    const source = String(input.source || 'manual').slice(0, MAX_SOURCE);
    const sourceId =
      input.sourceId == null
        ? null
        : String(input.sourceId).slice(0, MAX_SOURCE_ID);
    const title = String(input.title || '').slice(0, MAX_TITLE);
    const text = String(input.text || '');
    const vector = input.vector;
    if (!text.trim())
      throw Object.assign(new Error('Texte vide.'), {
        code: 'VECTOR_TEXT_EMPTY',
      });
    if (text.length > MAX_TEXT)
      throw Object.assign(
        new Error(`Texte trop long (maximum ${MAX_TEXT} caractères).`),
        { code: 'VECTOR_TEXT_TOO_LARGE' },
      );
    if (!Array.isArray(vector) || vector.length === 0)
      throw Object.assign(new Error('Vecteur absent.'), {
        code: 'VECTOR_EMPTY',
      });
    if (vector.some((value) => !Number.isFinite(Number(value))))
      throw Object.assign(new Error('Vecteur invalide.'), {
        code: 'VECTOR_INVALID',
      });
    const id = String(input.id || idFor(source, sourceId, text)).slice(0, 200);
    const now = Date.now();
    const payload = encryptJson(
      {
        sourceId,
        title,
        text,
        metadata: input.metadata ?? null,
        vector: vector.map(Number),
      },
      dataKey,
      id,
    );
    upsertStatement.run(id, source, vector.length, payload, now, now);
    return { id, source, sourceId, title, dimensions: vector.length };
  }

  function get(id) {
    const row = getStatement.get(String(id));
    return row ? decodeRow(row) : null;
  }

  function search(queryVector, { limit = 10, source = null } = {}) {
    if (!Array.isArray(queryVector) || queryVector.length === 0)
      throw Object.assign(new Error('Vecteur de requête absent.'), {
        code: 'VECTOR_QUERY_EMPTY',
      });
    const rows = source
      ? bySourceStatement.all(String(source).slice(0, MAX_SOURCE))
      : allStatement.all();
    const results = [];
    for (const row of rows) {
      let decoded;
      try {
        decoded = decodeRow(row);
      } catch {
        // A corrupted row must not make every other search fail.
        continue;
      }
      const score = cosine(queryVector, decoded.vector);
      // A zero score means no lexical overlap (or an orthogonal vector); it is
      // not a useful result and would otherwise fill an empty search with junk.
      if (!Number.isFinite(score) || score <= 0) continue;
      results.push({
        id: decoded.id,
        source: decoded.source,
        sourceId: decoded.sourceId,
        title: decoded.title,
        text: decoded.text,
        metadata: decoded.metadata,
        score,
      });
    }
    results.sort(
      (left, right) =>
        right.score - left.score || left.id.localeCompare(right.id),
    );
    return results.slice(
      0,
      Math.max(1, Math.min(MAX_LIMIT, Math.trunc(limit) || 10)),
    );
  }

  function remove(id) {
    return deleteStatement.run(String(id)).changes > 0;
  }

  function stats() {
    const count = db
      .prepare('SELECT COUNT(*) AS n FROM vector_documents')
      .get().n;
    const sources = db
      .prepare(
        'SELECT source, COUNT(*) AS n FROM vector_documents GROUP BY source ORDER BY source',
      )
      .all();
    return { count, sources };
  }

  return {
    upsert,
    get,
    search,
    remove,
    stats,
    encrypted: true,
    file,
    close: () => {
      db.close();
      if (memory) return;
      for (const suffix of ['', '-wal', '-shm'])
        if (existsSync(`${file}${suffix}`))
          try {
            chmodSync(`${file}${suffix}`, 0o600);
          } catch {
            // Best effort, as above.
          }
    },
  };
}

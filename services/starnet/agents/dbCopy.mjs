/**
 * Bulk copy into PostgreSQL through `COPY … FROM STDIN`.
 *
 * The batched `INSERT` path is fine for a few thousand rows; `companies` holds
 * tens of millions, and a round trip per batch would take hours. `COPY` streams
 * CSV straight into the server, so the copy costs one pass and no client-side
 * statement cache. It needs `pg-copy-streams`, imported only when used.
 *
 * CSV rules that matter here:
 *  - `NULL` is an empty, *unquoted* field (`NULL ''`), so an empty string stays
 *    an empty string (`""`);
 *  - every text value is quoted, quotes doubled: tabs, newlines and commas in a
 *    company address cannot break a row;
 *  - numbers are written bare, and a BLOB becomes PostgreSQL's `\x…` bytea.
 */

import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** One CSV field for a PostgreSQL column of `pgType`. */
export function csvField(value, pgType) {
  if (value === null || value === undefined) return '';
  if (pgType === 'bytea') {
    const buffer = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
    return `"\\x${buffer.toString('hex')}"`;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'bigint') return String(value);
  const text = String(value).replace(/"/g, '""');
  return `"${text}"`;
}

/** One CSV line, in the column order of the COPY statement. */
export function csvLine(row, columns) {
  return columns.map((column) => csvField(row[column.name], column.pgType)).join(',');
}

/**
 * Stream `rows` into `schema.table`.
 *
 * @param {{client: object, schema: string, table: string, columns: object[],
 *   rows: AsyncIterable<object>, chunkBytes?: number,
 *   onProgress?: (count: number) => void}} options
 */
export async function copyRows({
  client,
  schema,
  table,
  columns,
  rows,
  chunkBytes = 1 << 20,
  onProgress = null,
}) {
  const { from: copyFrom } = await import('pg-copy-streams');
  const target = `"${schema.replace(/"/g, '""')}"."${table.replace(/"/g, '""')}"`;
  const names = columns.map((column) => `"${column.name.replace(/"/g, '""')}"`).join(', ');
  const stream = client.query(
    copyFrom(
      `COPY ${target} (${names}) FROM STDIN WITH (FORMAT csv, NULL '', QUOTE '"', ESCAPE '"')`,
    ),
  );

  let count = 0;
  const source = Readable.from(
    (async function* generate() {
      let buffer = '';
      for await (const row of rows) {
        buffer += `${csvLine(row, columns)}\n`;
        count += 1;
        if (buffer.length >= chunkBytes) {
          yield buffer;
          buffer = '';
          if (onProgress) onProgress(count);
        }
      }
      if (buffer) yield buffer;
      if (onProgress) onProgress(count);
    })(),
  );

  await pipeline(source, stream);
  return { rows: count };
}

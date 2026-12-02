/**
 * Bulk archives → the company book, with live progress.
 *
 * A downloaded ZIP is not an integration until its rows are in the local
 * database. This module reads the archive through its central directory, finds
 * the CSV/TSV tables inside, parses them into records, hands the records to the
 * shared row mapper, and reports every batch on the same `data_loads` table the
 * loader view reads. Download progress and import progress are two rows per
 * file: `file:<id>:dl` counted in bytes, `file:<id>:import` counted in rows.
 */

import { existsSync, readFileSync } from 'node:fs';
import { LOCAL_HEADER, zipMembers } from './zipArchive.js';
export { zipMembers } from './zipArchive.js';
import { companiesFromRows } from './companyRows.js';
import { SECTOR_IDS, inferSector } from './sectors.js';
import { companyKey } from './store.js';

function countOf(text, character) {
  let total = 0;
  for (const char of text) if (char === character) total += 1;
  return total;
}

/** One delimited line, quotes and doubled quotes included. */
function parseLine(line, delimiter) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      cells.push(cell);
      cell = '';
      continue;
    }
    cell += char;
  }
  cells.push(cell);
  return cells;
}

/**
 * A CSV/TSV/Semicolon table as records. The delimiter is the one that appears
 * most often in the header line, so a French `;` export and an American `,`
 * export both land as the same objects.
 */
export function parseDelimited(text, { limit = 500_000 } = {}) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (!lines.length) return { header: [], rows: [], total: 0 };
  const sample = lines[0];
  const delimiter = [',', ';', '\t'].reduce(
    (best, candidate) =>
      countOf(sample, candidate) > countOf(sample, best) ? candidate : best,
    ',',
  );
  const header = parseLine(sample, delimiter).map((cell) =>
    cell.trim().toLowerCase(),
  );
  const rows = [];
  for (let index = 1; index < lines.length && rows.length < limit; index += 1) {
    const cells = parseLine(lines[index], delimiter);
    if (cells.length < 2) continue;
    if (cells.every((cell) => cell.trim() === '')) continue;
    const row = {};
    let filled = 0;
    header.forEach((key, position) => {
      const name = key || `col_${position}`;
      const value = cells[position] ?? '';
      if (value !== '') filled += 1;
      row[name] = value;
    });
    if (!filled) continue;
    rows.push(row);
  }
  return { header, rows, total: lines.length - 1 };
}

const TABLE_MEMBER = /\.(csv|tsv|txt)$/i;

/**
 * Registers are not all UTF-8 (the Mexican DENUE is Windows-1252): a text full
 * of replacement characters is decoded as Latin-1 instead of stored as mojibake.
 */
function decodeBytes(data) {
  const utf8 = data.toString('utf8');
  const broken = (utf8.match(/\uFFFD/g) || []).length;
  return broken > Math.max(20, utf8.length / 2000)
    ? data.toString('latin1')
    : utf8;
}

/**
 * Import a downloaded file into the book, reporting rows against the total on
 * `data_loads`. Every batch is committed on its own, so an interrupted import
 * keeps the rows it already wrote and resumes from the row count.
 *
 * @returns {Promise<{ok: boolean, reason?: string, total?: number,
 *   extracted?: number, written?: number, tables?: string[]}>}
 */
export async function importArchive({
  file,
  store,
  loadId,
  source = 'file',
  country = null,
  label = null,
  batch = 1000,
  maxMembers = 2,
} = {}) {
  if (!store) return { ok: false, reason: 'base locale indisponible' };
  if (!file || !existsSync(file)) return { ok: false, reason: 'fichier absent' };
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    return { ok: false, reason: `lecture impossible : ${String(error.message)}` };
  }
  const tables = [];
  try {
    if (bytes.length > 4 && bytes.readUInt32LE(0) === LOCAL_HEADER) {
      tables.push(
        ...zipMembers(bytes)
          .filter((member) => TABLE_MEMBER.test(member.name))
          .sort((left, right) => right.size - left.size)
          .slice(0, maxMembers)
          .map((member) => ({
            name: member.name,
            text: decodeBytes(member.data),
          })),
      );
    } else {
      tables.push({ name: file, text: decodeBytes(bytes) });
    }
  } catch (error) {
    return {
      ok: false,
      reason: `archive illisible : ${String(error.message).slice(0, 140)}`,
    };
  }
  if (!tables.length)
    return { ok: false, reason: 'aucune table CSV/TSV dans l’archive' };

  const parsed = tables.map((table) => ({
    ...table,
    ...parseDelimited(table.text),
  }));
  const total = parsed.reduce((sum, table) => sum + table.rows.length, 0);
  if (!total) return { ok: false, reason: 'aucune ligne de données' };

  await store.startLoad({
    id: loadId,
    source,
    label: label || `Import · ${String(file).split(/[\\/]/).pop()}`,
    scope: country,
    unit: 'lignes',
    total,
    reset: true,
  });

  let extracted = 0;
  let written = 0;
  let merged = 0;
  let updated = 0;
  const sample = [];
  for (const table of parsed) {
    for (let offset = 0; offset < table.rows.length; offset += batch) {
      const chunk = table.rows.slice(offset, offset + batch);
      const companies = companiesFromRows(chunk, {
        country,
        source,
        limit: chunk.length,
      });
      // A register often names the activity in a long sentence. The book stores
      // a sector id; the sentence is kept as the industry, not thrown away.
      for (const company of companies) {
        const raw = company.sector;
        if (!raw || SECTOR_IDS.includes(raw)) continue;
        company.industry = company.industry || raw.slice(0, 160);
        company.sector = inferSector(`${company.name} ${raw}`).sector;
      }
      // An archive usually re-publishes companies the book already holds:
      // reuse the existing row (and its coordinates/enrichment) instead of
      // adding a second copy under the archive's own key.
      for (const company of companies) {
        const match = store.findMatch?.(company);
        if (match) {
          company.id = match.id;
          // The archive re-publishing the row it already gave us is an update,
          // not a rapprochement: counting it would read "62 787 rapprochées"
          // for a file that only ever merged a few dozen foreign rows.
          if (match.source !== source) merged += 1;
          else updated += 1;
        } else if (sample.length < 25)
          sample.push({ ...company, id: companyKey(source, company) });
      }
      written += await store.upsertMany(companies);
      extracted += chunk.length;
      await store.addLoad(loadId, {
        extracted: chunk.length,
        written: companies.length,
        total,
        unit: 'lignes',
      });
    }
  }
  await store.addLoad(loadId, { total, unit: 'lignes', status: 'done' });
  return {
    ok: true,
    total,
    extracted,
    written,
    merged,
    updated,
    sample,
    tables: parsed.map((table) => table.name),
  };
}

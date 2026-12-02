/**
 * The archives the directory script downloaded, as the agents see them.
 *
 * `scripts/directories.mjs` downloads a register and records it in
 * `.gev/directories/manifest.json`; until now only that script could import the
 * result, so an archive on disk waited for a terminal. This module reads the
 * same manifest and imports every archive into the book with the same load ids
 * (`file:<id>:import`), which is what lets the operations panel finish the job
 * from the browser.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { importArchive } from './bulkImport.js';

/** Root of the downloaded archives, shared with the script. */
export function bulkRoot(
  root = process.env.GEV_DIRECTORIES_ROOT || '.gev/directories',
) {
  return resolve(root);
}

export function readBulkManifest(root) {
  const file = resolve(bulkRoot(root), 'manifest.json');
  if (!existsSync(file)) return { files: {} };
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { files: {} };
  }
}

/** One entry per downloaded register, largest import first. */
export function listBulkSources(root) {
  const files = readBulkManifest(root).files || {};
  return Object.entries(files)
    .map(([id, record]) => {
      const path = record.path ? resolve(bulkRoot(root), record.path) : null;
      return {
        id,
        label: record.label || id,
        country: record.country || null,
        bytes: Number(record.bytes) || 0,
        rows: Number(record.importedRows) || 0,
        path,
        present: Boolean(path && existsSync(path)),
        importedAt: record.importedAt || null,
        downloadedAt: record.downloadedAt || null,
      };
    })
    .sort(
      (left, right) =>
        right.rows - left.rows || left.id.localeCompare(right.id),
    );
}

/**
 * Record an archive the server downloaded itself, in the same manifest the CLI
 * writes. Without this the file exists on disk but the panel would still show
 * the product as "non téléchargé" and never import it.
 */
export function recordBulkFile({
  root,
  id,
  label = null,
  country = null,
  bytes = 0,
  path,
  resolvedUrl = null,
  importedRows = 0,
} = {}) {
  if (!id || !path) throw new TypeError('recordBulkFile needs an id and a path');
  const base = bulkRoot(root);
  const file = resolve(base, 'manifest.json');
  const data = readBulkManifest(root);
  data.files = data.files || {};
  const previous = data.files[id] || {};
  data.files[id] = {
    ...previous,
    id,
    label: label || previous.label || id,
    country: country || previous.country || null,
    bytes: Number(bytes) || previous.bytes || 0,
    path: relative(base, resolve(path)) || resolve(path),
    resolvedUrl: resolvedUrl || previous.resolvedUrl || null,
    resolvedAt: resolvedUrl ? new Date().toISOString() : previous.resolvedAt || null,
    downloadedAt: new Date().toISOString(),
    importedRows: Number(importedRows) || Number(previous.importedRows) || 0,
    importedAt: importedRows ? new Date().toISOString() : previous.importedAt || null,
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return data.files[id];
}

/**
 * Import every downloaded archive (or the given ids).
 *
 * A failure is reported per archive and never stops the others: one broken ZIP
 * must not cost the other nine their import.
 */
export async function importBulkSources({ store, root, ids = null } = {}) {
  if (!store)
    return {
      imported: 0,
      failed: 0,
      results: [],
      error: 'base locale indisponible',
    };
  const wanted = ids?.length ? new Set(ids) : null;
  const sources = listBulkSources(root).filter(
    (source) => source.present && (!wanted || wanted.has(source.id)),
  );
  const results = [];
  for (const source of sources) {
    const loadId = `file:${source.id}:import`;
    const result = await importArchive({
      file: source.path,
      store,
      loadId,
      source: source.id,
      country: source.country,
      label: `${source.label} · import`,
    });
    if (!result.ok) {
      store.failLoad(loadId, result.reason);
      results.push({ id: source.id, ok: false, reason: result.reason });
      continue;
    }
    results.push({
      id: source.id,
      ok: true,
      total: result.total,
      written: result.written,
      merged: result.merged || 0,
    });
  }
  return {
    imported: results.filter((row) => row.ok).length,
    failed: results.filter((row) => !row.ok).length,
    results,
  };
}

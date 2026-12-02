#!/usr/bin/env node
/**
 * Bulk company-directory collector.
 *
 *   node scripts/directories.mjs list
 *   node scripts/directories.mjs resolve companieshouse
 *   node scripts/directories.mjs download companieshouse --max-bytes=600000000
 *   node scripts/directories.mjs watch --fail-on-error
 *   node scripts/directories.mjs status
 *
 * A download is an explicit act: the default cap is 512 MiB, the destination is
 * `.gev/directories/` (never committed), and every file is written to a `.part`
 * then renamed, with its size and SHA-256 recorded in a manifest. The script
 * never follows a non-https URL, never sends a credential, and stops a response
 * that exceeds the cap instead of filling the disk.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { businessDbFile } from '../services/starnet/agents/store.js';
import {
  openWriteStore,
  postgresWriteUrl,
  writeStoreKind,
} from '../services/starnet/agents/pgStore.mjs';
import { withWriteLock, withPostgresWriteLock } from '../services/starnet/agents/writeLock.mjs';
import {
  isReusable,
  openDownloadStore,
} from '../services/starnet/agents/downloadStore.js';
import {
  archiveDownloadedFile,
  archiveSettings,
  restoreDownloadedFile,
} from '../services/starnet/agents/downloadArchive.js';
import { importArchive } from '../services/starnet/agents/bulkImport.js';
import {
  classifyIndustriesWithAi,
  enrichCompaniesWithAi,
} from '../services/starnet/agents/aiEnrich.js';
import { aiConfig } from '../server/providers/ai.js';
import {
  BULK_BLOCKED,
  BULK_DIRECTORIES,
  bulkCoverage,
  companiesHouseLatest,
  brazilLatest,
  fetchHttps,
  resolveBulkDownload,
} from '../services/starnet/agents/bulkDirectories.js';

const USER_AGENT =
  'Sextant/1.0 (bulk directory collector; contact@sextant.app)';
const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;
const DEFAULT_ROOT = resolve('.gev/directories');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: 'boolean', default: false },
    url: { type: 'string' },
    out: { type: 'string' },
    'max-bytes': { type: 'string' },
    timeout: { type: 'string', default: '20000' },
    'download-timeout': { type: 'string', default: '300000' },
    'dry-run': { type: 'boolean', default: false },
    'fail-on-error': { type: 'boolean', default: false },
    // A download imports itself by default: an archive on disk that nobody
    // reads is storage, not data. Both steps can be switched off.
    'no-import': { type: 'boolean', default: false },
    'no-enrich': { type: 'boolean', default: false },
    // Keep the archive on disk even when an R2 bucket is configured.
    'no-archive': { type: 'boolean', default: false },
    'keep-local': { type: 'boolean', default: false },
    limit: { type: 'string' },
    // A downloaded archive is reused for a week unless --refresh is given:
    // the local SQL row and the ETag decide, not a fresh download.
    'max-age': { type: 'string', default: '168' },
    refresh: { type: 'boolean', default: false },
  },
});

const command = positionals[0] || 'list';
const targetId = positionals[1] || null;
const root = resolve(values.out || DEFAULT_ROOT);
const manifestPath = join(root, 'manifest.json');
const watchPath = join(root, 'watch.json');

function fail(message) {
  console.error(`directories: ${message}`);
  process.exitCode = 1;
  return null;
}

function manifest() {
  if (!existsSync(manifestPath)) return { files: {} };
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return { files: {} };
  }
}

function saveManifest(data) {
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * The book the run writes to: PostgreSQL when it is the configured target,
 * SQLite otherwise. A failure to open must not stop a download.
 */
async function progressStore() {
  try {
    return await openWriteStore();
  } catch {
    return null;
  }
}

/** The local SQL cache: a failure opens it read-only-ish, never a crash. */
function downloadCache() {
  try {
    return openDownloadStore();
  } catch {
    return null;
  }
}

function humanBytes(bytes) {
  if (!Number.isFinite(bytes)) return '?';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} Go`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} Mo`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${bytes} o`;
}

function entryOrFail(id) {
  const entry = BULK_DIRECTORIES.find((candidate) => candidate.id === id);
  if (!entry) return fail(`unknown directory ${JSON.stringify(id)}`);
  return entry;
}

function printCatalog() {
  if (values.json) {
    console.log(
      JSON.stringify(
        {
          coverage: bulkCoverage(),
          directories: BULK_DIRECTORIES,
          blocked: BULK_BLOCKED,
        },
        null,
        2,
      ),
    );
    return;
  }
  const coverage = bulkCoverage();
  console.log(
    `${coverage.total} annuaires téléchargeables · ${coverage.countriesCount} pays · ${coverage.direct} directs · ${coverage.blocked} bloqués`,
  );
  for (const entry of BULK_DIRECTORIES) {
    const access = entry.access.padEnd(6);
    console.log(
      `${entry.id.padEnd(22)} ${access} ${entry.country.padEnd(5)} ${entry.label} — ${entry.format}`,
    );
  }
  console.log(
    '\nTélécharger : node scripts/directories.mjs download <id> [--max-bytes=…] [--url=…]',
  );
}

function printStatus() {
  const data = manifest();
  const rows = Object.entries(data.files || {});
  if (values.json) {
    console.log(
      JSON.stringify({ manifest: manifestPath, files: data.files }, null, 2),
    );
    return;
  }
  if (!rows.length) {
    console.log(`Aucun fichier téléchargé (${manifestPath}).`);
    return;
  }
  for (const [id, file] of rows) {
    const exists = existsSync(file.path);
    const size = exists
      ? humanBytes(statSync(file.path).size)
      : file.archive
        ? 'distant'
        : 'manquant';
    console.log(
      `${id.padEnd(22)} ${size.padEnd(10)} ${file.sha256?.slice(0, 12) || '—'}  ${file.path}${
        file.archive?.key ? `  [archive ${file.archive.key}]` : ''
      }`,
    );
  }
}

async function resolveEntry(entry) {
  if (values.url) {
    const url = new URL(values.url);
    if (url.protocol !== 'https:') throw new Error('--url must use https');
    return { id: entry.id, kind: 'override', url: url.toString() };
  }
  const cached = manifest().files?.[entry.id];
  if (
    cached?.resolvedUrl &&
    Date.now() - Date.parse(cached.resolvedAt || 0) < 12 * 3600_000
  )
    return {
      id: entry.id,
      kind: 'cache',
      url: cached.resolvedUrl,
      resolvedAt: cached.resolvedAt,
    };
  return resolveBulkDownload(entry.id, {
    timeoutMs: Number(values.timeout) || 20_000,
  });
}

async function download() {
  const entry = entryOrFail(targetId);
  if (!entry) return;
  if (
    ['manual', 'page'].includes(entry.download?.type) &&
    !values.url &&
    entry.id !== 'companieshouse' &&
    entry.id !== 'cnpj'
  ) {
    return fail(
      `${entry.id} changes its filename by hand: open ${entry.url} and pass --url=<file> once you have it`,
    );
  }
  const resolved = await resolveEntry(entry);
  if (!resolved) return;
  if (resolved.kind === 'index') {
    return fail(
      `${entry.id} resolved to a directory (${resolved.url}); pick a file inside it and pass --url=<file>`,
    );
  }
  if (values['dry-run']) {
    console.log(JSON.stringify(resolved, null, 2));
    return;
  }
  const cache = downloadCache();
  const known = cache?.get(entry.id) || null;
  const maxAgeMs = (Number(values['max-age']) || 168) * 3600_000;
  // A register archived to R2 had its local copy removed on purpose: bring it
  // back before deciding anything, so the reuse check sees a real file.
  await restoreIfArchived(entry.id);
  if (!values.refresh && isReusable(known, { maxAgeMs })) {
    const data = manifest();
    const record = data.files?.[entry.id];
    if (record?.path && existsSync(record.path)) {
      cache.touch(entry.id);
      console.log(
        `${entry.id}: déjà en cache local (${humanBytes(known.bytes)}, ${Math.round((Date.now() - known.fetched_at) / 3600_000)} h) — aucun téléchargement`,
      );
      cache.close();
      await autoImport(entry.id, data);
      return;
    }
  }
  const maxBytes = Number(values['max-bytes']) || DEFAULT_MAX_BYTES;
  // The filename comes from the resolved URL: the response is not read yet.
  const fileName = (
    basename(new URL(resolved.url).pathname) || `${entry.id}.bin`
  ).replace(/[^A-Za-z0-9._-]/g, '_');
  const directory = join(root, entry.id);
  mkdirSync(directory, { recursive: true });
  const destination = join(directory, fileName);
  const partial = `${destination}.part`;
  const response = await fetchHttps(resolved.url, {
    redirect: 'follow',
    headers: {
      Accept: '*/*',
      'User-Agent': USER_AGENT,
      // A stale-but-known file asks for a 304 instead of the whole archive.
      ...(known?.etag ? { 'If-None-Match': known.etag } : {}),
      ...(known?.last_modified
        ? { 'If-Modified-Since': known.last_modified }
        : {}),
      ...(entry.download?.headers || {}),
    },
    signal: AbortSignal.timeout(Number(values['download-timeout']) || 300_000),
  });
  if (response.status === 304) {
    const data = manifest();
    const record = data.files?.[entry.id];
    if (record?.path && existsSync(record.path)) {
      cache?.touch(entry.id);
      cache?.close();
      console.log(
        `${entry.id}: inchangé sur le serveur (304) — fichier local réutilisé`,
      );
      await autoImport(entry.id, data);
      return;
    }
  }
  if (response.status !== 200)
    return fail(`${entry.id}: HTTP ${response.status} for ${resolved.url}`);
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    return fail(
      `${entry.id}: declared ${humanBytes(declared)} exceeds the ${humanBytes(maxBytes)} cap (raise --max-bytes)`,
    );
  const hash = createHash('sha256');
  const progress = await progressStore();
  const loadId = `file:${entry.id}:dl`;
  progress?.startLoad({
    id: loadId,
    source: 'file',
    label: `${entry.label} · téléchargement`,
    scope: entry.country || null,
    unit: 'octets',
    total: Number.isFinite(declared) ? declared : null,
  });
  let reported = 0;
  let reportedAt = Date.now();
  let bytes = 0;
  const out = await import('node:fs/promises').then((fs) =>
    fs.open(partial, 'w'),
  );
  try {
    for await (const chunk of Readable.fromWeb(response.body)) {
      bytes += chunk.length;
      // Report every 2 MiB (or every second on a slow link), not every chunk.
      if (
        progress &&
        bytes - reported >= 2 * 1024 * 1024 &&
        Date.now() - reportedAt >= 300
      ) {
        progress.addLoad(loadId, {
          extracted: bytes - reported,
          total: Number.isFinite(declared) ? declared : null,
          unit: 'octets',
        });
        reported = bytes;
        reportedAt = Date.now();
      }
      if (bytes > maxBytes)
        throw new Error(
          `response exceeded the ${humanBytes(maxBytes)} cap; partial file removed`,
        );
      hash.update(chunk);
      await out.write(chunk);
    }
  } catch (error) {
    await out.close();
    rmSync(partial, { force: true });
    progress?.settleLoad(
      loadId,
      'blocked',
      String(error.message).slice(0, 200),
    );
    progress?.close();
    return fail(`${entry.id}: ${error.message}`);
  }
  await out.close();
  renameSync(partial, destination);
  progress?.addLoad(loadId, {
    extracted: bytes - reported,
    total: bytes,
    unit: 'octets',
    status: 'done',
  });
  progress?.close();
  const digest = hash.digest('hex');
  const data = manifest();
  data.files ||= {};
  data.files[entry.id] = {
    directory: entry.id,
    label: entry.label,
    // The register's own country: the file rarely carries it, and the import
    // must not leave 68 000 rows without one.
    country: entry.country || null,
    licence: entry.licence,
    source: entry.url,
    resolvedUrl: resolved.url,
    resolvedAt: resolved.resolvedAt || new Date().toISOString(),
    path: destination,
    contentType: response.headers.get('content-type') || null,
    bytes,
    sha256: digest,
    downloadedAt: new Date().toISOString(),
  };
  saveManifest(data);
  cache?.record({
    id: entry.id,
    url: resolved.url,
    etag: response.headers.get('etag'),
    lastModified: response.headers.get('last-modified'),
    contentType: response.headers.get('content-type'),
    bytes,
    sha256: digest,
    path: destination,
  });
  cache?.close();
  console.log(
    `${entry.id}: ${humanBytes(bytes)} → ${destination} (sha256 ${digest.slice(0, 16)}…)`,
  );
  await autoImport(entry.id, data);
  await archiveAfterDownload(entry, data);
}

/**
 * Send a freshly downloaded register to the bucket, then release the disk.
 *
 * The import above runs first because it reads the file; the eviction happens
 * inside `archiveDownloadedFile`, after the upload is confirmed. An archive
 * failure is reported and never swallowed silently, and the local file stays.
 */
async function archiveAfterDownload(entry, data) {
  if (values['no-archive']) {
    console.log(`${entry.id}: archivage distant désactivé (--no-archive)`);
    return;
  }
  const settings = values['keep-local']
    ? { ...archiveSettings(), keepLocal: true }
    : archiveSettings();
  if (!settings.enabled) return;
  const record = data.files?.[entry.id];
  if (!record?.path) return;
  try {
    const result = await archiveDownloadedFile({
      file: record.path,
      id: entry.id,
      settings,
      previous: record,
      onProgress: ({ part, parts, uploaded, total }) => {
        if (parts > 1 && part % 4 === 0 && part < parts)
          console.log(
            `${entry.id}: envoi ${part}/${parts} · ${humanBytes(uploaded)} / ${humanBytes(total)}`,
          );
      },
    });
    if (!result.ok) {
      console.log(`${entry.id}: archivage ignoré — ${result.reason}`);
      return;
    }
    record.archive = result.archive;
    record.local = !result.evicted;
    if (result.evicted) record.evictedAt = new Date().toISOString();
    saveManifest(data);
    console.log(
      `${entry.id}: ${result.skipped ? 'déjà archivé' : 'archivé'} → ${result.key}${
        result.evicted ? ' · copie locale libérée' : ' · copie locale conservée'
      }`,
    );
  } catch (error) {
    // The upload did not complete: the file is still on disk, which is the
    // local fallback, and the manifest keeps no archive claim.
    console.log(
      `${entry.id}: archivage impossible — ${String(error?.message || error).slice(0, 160)}`,
    );
  }
}

/** Bring back a register whose local copy was evicted after archiving. */
async function restoreIfArchived(id) {
  const data = manifest();
  const record = data.files?.[id];
  if (!record?.archive?.key) return false;
  if (record.path && existsSync(record.path)) return false;
  const settings = archiveSettings();
  if (!settings.enabled) return false;
  try {
    const restored = await restoreDownloadedFile({
      record,
      file: record.path,
      settings,
    });
    if (!restored.ok) return false;
    record.local = true;
    saveManifest(data);
    console.log(`${id}: archive restituée (${humanBytes(restored.size)})`);
    return true;
  } catch (error) {
    console.log(
      `${id}: restitution impossible — ${String(error?.message || error).slice(0, 160)}`,
    );
    return false;
  }
}

/** Download → import → AI enrichment, each step reporting what it did. */
async function autoImport(id, data) {
  if (values['no-import']) {
    console.log(`${id}: import automatique désactivé (--no-import)`);
    return;
  }
  const store = await progressStore();
  if (!store) return;
  try {
    const result = await importOne(store, data, id);
    if (!result.ok) {
      console.log(`${id}: import automatique impossible — ${result.reason}`);
      return;
    }
    console.log(
      `${id}: ${result.written}/${result.total} lignes importées automatiquement${
        result.merged ? ` · ${result.merged} rapprochée(s)` : ''
      }`,
    );
    reportEnrichment(id, result);
  } finally {
    store.close();
  }
}

async function importOne(store, data, id) {
  const record = data.files?.[id];
  if (!record?.path)
    return { id, ok: false, reason: 'aucun fichier téléchargé' };
  const loadId = `file:${id}:import`;
  // One writer per book: a census import or another directory import already
  // running must fail here with a readable reason, not interleave its batches.
  let result;
  const runImport = () =>
    importArchive({
      file: record.path,
      store,
      loadId,
      source: id,
      country: record.country || null,
      label: `${record.label || id} · import`,
    });
  try {
    // One writer per book, whichever book it is: the SQLite file lock or the
    // PostgreSQL advisory lock. A second import is refused, never interleaved.
    result =
      writeStoreKind() === 'postgres'
        ? await withPostgresWriteLock(
            { url: postgresWriteUrl(), label: 'sextant:business-import' },
            runImport,
          )
        : await withWriteLock(
            { dbFile: businessDbFile(), label: `import ${id}` },
            runImport,
          );
  } catch (error) {
    if (error?.name === 'ImportLockedError')
      return { id, ok: false, reason: error.message };
    throw error;
  }
  if (!result.ok) {
    store.failLoad(loadId, result.reason);
    return { id, ok: false, reason: result.reason };
  }
  record.importedAt = new Date().toISOString();
  record.importedRows = result.written;
  saveManifest(data);
  const sample = result.sample || [];
  const enrichment =
    !values['no-enrich'] && sample.length
      ? await enrichCompaniesWithAi({ store, companies: sample })
      : null;
  return {
    id,
    ok: true,
    total: result.total,
    written: result.written,
    merged: result.merged || 0,
    sample,
    enrichment,
    tables: result.tables,
  };
}

function reportEnrichment(id, result) {
  if (values['no-enrich']) return;
  if (!result.sample?.length) {
    console.log(`${id}: aucune fiche nouvelle à enrichir`);
    return;
  }
  if (!result.enrichment) return;
  console.log(
    result.enrichment.ok
      ? `${id}: ${result.enrichment.enriched} fiche(s) enrichie(s) par ${result.enrichment.model}`
      : `${id}: enrichissement IA ignoré — ${result.enrichment.reason}`,
  );
}

/** `import <id>`, or `import-all` / `import all`: every archive on disk. */
async function importBulk() {
  const data = manifest();
  const ids =
    targetId && targetId !== 'all' ? [targetId] : Object.keys(data.files || {});
  if (!ids.length)
    return fail('aucun fichier téléchargé — lance `download <id>` d’abord');
  const store = await progressStore();
  if (!store) return fail('base locale indisponible');
  try {
    const results = [];
    for (const id of ids) results.push(await importOne(store, data, id));
    if (values.json) {
      console.log(JSON.stringify(results, null, 2));
    } else {
      for (const result of results) {
        console.log(
          result.ok
            ? `${result.id}: ${result.written}/${result.total} lignes (${result.tables.join(', ')})${
                result.merged ? ` · ${result.merged} rapprochée(s)` : ''
              }`
            : `${result.id}: échec — ${result.reason}`,
        );
        if (result.ok) reportEnrichment(result.id, result);
      }
      const landed = results.filter((result) => result.ok);
      console.log(
        `${landed.length}/${results.length} archive(s) importée(s) · ${landed.reduce(
          (sum, result) => sum + (result.written || 0),
          0,
        )} entreprises`,
      );
    }
    if (results.some((result) => !result.ok)) process.exitCode = 1;
  } finally {
    store.close();
  }
}

async function classifyIndustries() {
  if (!targetId) return fail('classify needs a source id (see `status`)');
  const store = await progressStore();
  if (!store) return fail('base locale indisponible');
  try {
    if (values['dry-run']) {
      const pending = store.query(
        `SELECT industry, COUNT(*) AS count FROM companies
         WHERE source = ? AND industry IS NOT NULL AND (sector = 'other' OR sector IS NULL)
         GROUP BY industry ORDER BY count DESC LIMIT ?`,
        [targetId, Number(values.limit) || 40],
      );
      const config = aiConfig();
      console.log(
        JSON.stringify(
          {
            endpoint: `${config.baseUrl}/chat/completions`,
            model: config.model,
            provider: config.provider,
            keyConfigured: Boolean(config.key),
            industries: pending.length,
            total: pending.reduce((sum, row) => sum + row.count, 0),
            sample: pending.slice(0, 5),
          },
          null,
          2,
        ),
      );
      return;
    }
    const result = await classifyIndustriesWithAi({
      store,
      source: targetId,
      limit: Number(values.limit) || 40,
    });
    if (!result.ok) return fail(`${targetId}: ${result.reason}`);
    console.log(
      `${targetId}: ${result.industries} activité(s) classée(s), ${result.updated} fiche(s) mises à jour par ${result.model}`,
    );
  } finally {
    store.close();
  }
}

async function probe(entry) {
  const started = Date.now();
  const url = entry.download?.url || entry.url;
  try {
    const response = await fetchHttps(url, {
      redirect: 'follow',
      headers: {
        Accept: 'application/xml, application/json, text/html, */*',
        Range: 'bytes=0-8191',
        'User-Agent': USER_AGENT,
        ...(entry.download?.headers || {}),
      },
      signal: AbortSignal.timeout(Number(values.timeout) || 20_000),
    });
    let latest = null;
    if (entry.id === 'companieshouse' || entry.id === 'cnpj') {
      const body = await response.text();
      latest =
        entry.id === 'companieshouse'
          ? companiesHouseLatest(body)
          : brazilLatest(body);
    } else if (response.body) {
      await response.body.cancel().catch(() => {});
    }
    return {
      id: entry.id,
      url,
      ok: response.status >= 200 && response.status < 400,
      status: response.status,
      ms: Date.now() - started,
      latest: latest || null,
      error: null,
    };
  } catch (error) {
    return {
      id: entry.id,
      url,
      ok: false,
      status: null,
      ms: Date.now() - started,
      latest: null,
      error: String(error.message || error).slice(0, 200),
    };
  }
}

async function watch() {
  const results = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < BULK_DIRECTORIES.length) {
      const entry = BULK_DIRECTORIES[cursor];
      cursor += 1;
      results.push(await probe(entry));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  results.sort(
    (a, b) =>
      BULK_DIRECTORIES.findIndex((entry) => entry.id === a.id) -
      BULK_DIRECTORIES.findIndex((entry) => entry.id === b.id),
  );
  const reachable = results.filter((result) => result.ok).length;
  const report = {
    checkedAt: new Date().toISOString(),
    reachable,
    total: results.length,
    failures: results.filter((result) => !result.ok).length,
    results,
  };
  mkdirSync(root, { recursive: true });
  writeFileSync(watchPath, `${JSON.stringify(report, null, 2)}\n`);
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(
      `${reachable}/${results.length} annuaires joignables · rapport ${watchPath}`,
    );
    for (const result of results.filter((candidate) => !candidate.ok))
      console.log(
        `  ✖ ${result.id}: ${result.error || `HTTP ${result.status}`}`,
      );
    for (const result of results.filter((candidate) => candidate.latest))
      console.log(
        `  ↻ ${result.id}: ${result.latest.date || result.latest.month} (${result.latest.url})`,
      );
  }
  if (values['fail-on-error'] && reachable !== results.length)
    process.exitCode = 1;
}

switch (command) {
  case 'list':
  case 'catalog':
    printCatalog();
    break;
  case 'resolve': {
    const entry = entryOrFail(targetId);
    if (entry)
      try {
        console.log(JSON.stringify(await resolveEntry(entry), null, 2));
      } catch (error) {
        fail(`${entry.id}: ${error.message}`);
      }
    break;
  }
  case 'download':
    await download();
    break;
  case 'import':
  case 'import-all':
    await importBulk();
    break;
  case 'restore': {
    const entry = entryOrFail(targetId);
    if (!entry) break;
    const data = manifest();
    const record = data.files?.[entry.id];
    if (!record?.archive) {
      fail(`${entry.id}: aucune archive distante (lance download d’abord)`);
      break;
    }
    try {
      const restored = await restoreDownloadedFile({
        record,
        file: record.path,
        settings: archiveSettings(),
      });
      if (!restored.ok) {
        fail(`${entry.id}: ${restored.reason}`);
        break;
      }
      record.local = true;
      record.restoredAt = new Date().toISOString();
      saveManifest(data);
      console.log(
        `${entry.id}: ${humanBytes(restored.size)} → ${restored.file}`,
      );
    } catch (error) {
      fail(`${entry.id}: ${error.message}`);
    }
    break;
  }
  case 'classify':
    await classifyIndustries();
    break;
  case 'watch':
    await watch();
    break;
  case 'status':
    printStatus();
    break;
  default:
    fail(`unknown command ${JSON.stringify(command)}`);
}

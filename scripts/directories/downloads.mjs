/**
 * Layer 3 — the download use case.
 *
 * Resolve the register's URL, reuse the cache when the local copy is fresh,
 * stream the response to disk, record it in the manifest, then hand it to the
 * import and archive use cases. Layer 1 does the I/O.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  BULK_DIRECTORIES,
  resolveBulkDownload,
} from '../../services/starnet/agents/bulkDirectories.js';
import { isReusable } from '../../services/starnet/agents/downloadStore.js';
import { fileNameFor, humanBytes } from './format.mjs';
import { downloadCache, progressStore } from './stores.mjs';
import { USER_AGENT } from './settings.mjs';
import { writeBody } from './sink.mjs';

const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;

export function createDownloads({
  values,
  root,
  manifest,
  report,
  archive,
  imports,
  requestArchive,
}) {
  const { archiveAfterDownload, restoreIfArchived } = archive;

  function entryOrFail(id) {
    const entry = BULK_DIRECTORIES.find((candidate) => candidate.id === id);
    if (!entry) return report.fail(`unknown directory ${JSON.stringify(id)}`);
    return entry;
  }

  async function resolveEntry(entry) {
    if (values.url) {
      const url = new URL(values.url);
      if (url.protocol !== 'https:') throw new Error('--url must use https');
      return { id: entry.id, kind: 'override', url: url.toString() };
    }
    const cached = manifest.read().files?.[entry.id];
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

  async function download(targetId) {
    const entry = entryOrFail(targetId);
    if (!entry) return;
    if (
      ['manual', 'page'].includes(entry.download?.type) &&
      !values.url &&
      entry.id !== 'companieshouse' &&
      entry.id !== 'cnpj'
    ) {
      return report.fail(
        `${entry.id} changes its filename by hand: open ${entry.url} and pass --url=<file> once you have it`,
      );
    }
    const resolved = await resolveEntry(entry);
    if (!resolved) return;
    if (resolved.kind === 'index') {
      return report.fail(
        `${entry.id} resolved to a directory (${resolved.url}); pick a file inside it and pass --url=<file>`,
      );
    }
    if (values['dry-run']) {
      report.resolved(resolved);
      return;
    }
    const cache = downloadCache();
    const known = cache?.get(entry.id) || null;
    const maxAgeMs = (Number(values['max-age']) || 168) * 3600_000;
    if (!values.refresh && isReusable(known, { maxAgeMs })) {
      const data = manifest.read();
      const record = data.files?.[entry.id];
      // An archived register whose local copy was released comes back before
      // the cache is declared usable.
      if (record?.path && !existsSync(record.path) && record.archive?.key) {
        const restored = await restoreIfArchived(entry.id);
        if (restored.ok) record.path = restored.file;
      }
      if (record?.path && existsSync(record.path)) {
        cache.touch(entry.id);
        report.cacheHit({
          id: entry.id,
          bytes: humanBytes(known.bytes),
          hours: Math.round((Date.now() - known.fetched_at) / 3600_000),
        });
        cache.close();
        await imports.autoImport(entry.id, data);
        return;
      }
    }
    const maxBytes = Number(values['max-bytes']) || DEFAULT_MAX_BYTES;
    // The filename comes from the resolved URL: the response is not read yet.
    const fileName = fileNameFor(resolved.url, entry.id);
    const directory = join(root, entry.id);
    mkdirSync(directory, { recursive: true });
    const destination = join(directory, fileName);
    const partial = `${destination}.part`;
    const response = await requestArchive(resolved.url, {
      timeoutMs: Number(values['download-timeout']) || 300_000,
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
    });
    if (response.status === 304) {
      const data = manifest.read();
      const record = data.files?.[entry.id];
      if (record?.path && !existsSync(record.path) && record.archive?.key)
        await restoreIfArchived(entry.id);
      if (record?.path && existsSync(record.path)) {
        cache?.touch(entry.id);
        cache?.close();
        report.unchanged({ id: entry.id });
        await imports.autoImport(entry.id, data);
        return;
      }
    }
    if (response.status !== 200)
      return report.fail(
        `${entry.id}: HTTP ${response.status} for ${resolved.url}`,
      );
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes)
      return report.fail(
        `${entry.id}: declared ${humanBytes(declared)} exceeds the ${humanBytes(maxBytes)} cap (raise --max-bytes)`,
      );
    const progress = progressStore();
    const loadId = `file:${entry.id}:dl`;
    progress?.startLoad({
      id: loadId,
      source: 'file',
      label: `${entry.label} · téléchargement`,
      scope: entry.country || null,
      unit: 'octets',
      total: Number.isFinite(declared) ? declared : null,
    });
    let written;
    try {
      written = await writeBody({
        response,
        destination,
        partial,
        maxBytes,
        declared,
        progress,
        loadId,
        humanBytes,
      });
    } catch (error) {
      progress?.settleLoad(
        loadId,
        'blocked',
        String(error.message).slice(0, 200),
      );
      progress?.close();
      return report.fail(`${entry.id}: ${error.message}`);
    }
    progress?.close();
    const { bytes, sha256: digest } = written;
    const data = manifest.read();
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
    manifest.save(data);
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
    report.downloaded({
      id: entry.id,
      bytes: humanBytes(bytes),
      destination,
      digest: digest.slice(0, 16),
    });
    await imports.autoImport(entry.id, data);
    // Upload, verify, then release the local copy: a hundred registers on disk
    // is the thing that does not scale.
    await archiveAfterDownload(entry, data);
  }

  return { download, resolveEntry, entryOrFail };
}

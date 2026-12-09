/**
 * Layer 3 — the archive use case.
 *
 * Upload a downloaded register, then release the local copy; bring it back on
 * demand. It composes the archive client (layer 1) and the manifest (layer 1),
 * and reports facts to layer 4.
 */
import { existsSync } from 'node:fs';
import { BULK_DIRECTORIES } from '../../services/starnet/agents/bulkDirectories.js';
import {
  archiveDownloadedFile,
  restoreDownloadedFile,
} from '../../services/starnet/agents/downloadArchive.js';
import { humanBytes } from './format.mjs';

export function createArchive({ manifest, report, settings }) {
  /**
   * Archive one downloaded register and release its local copy only after the
   * upload is confirmed. What was stored is written to the manifest, so import
   * and `restore` can find it; a failed or unconfigured bucket keeps the file.
   */
  async function archiveAfterDownload(entry, data) {
    const record = data.files?.[entry.id];
    if (!record?.path) return null;
    if (!settings.enabled) {
      report.archiveDisabled({ id: entry.id, localOnly: settings.localOnly });
      return null;
    }
    try {
      const result = await archiveDownloadedFile({
        file: record.path,
        id: entry.id,
        settings,
        // The previous record lets an unchanged register cost one HEAD, not a
        // second upload of hundreds of megabytes.
        previous: record,
      });
      if (!result.ok) {
        report.archiveIgnored({ id: entry.id, reason: result.reason });
        return result;
      }
      record.archive = result.archive;
      record.archivedAt = new Date().toISOString();
      record.evicted = result.evicted;
      manifest.save(data);
      if (result.skipped)
        report.archiveUpToDate({ id: entry.id, key: result.archive.key });
      else
        report.archived({
          id: entry.id,
          bytes: humanBytes(result.archive.bytes),
          key: result.archive.key,
        });
      if (result.evicted) report.archiveEvicted({ id: entry.id });
      return result;
    } catch (error) {
      // The upload failed, not the download: the register stays on disk.
      report.archiveFailed({ id: entry.id, message: error.message });
      return null;
    }
  }

  /**
   * Bring one register back when its local copy was released once archived.
   * Idempotent: a file already on disk is left alone and reported as such.
   * @returns {Promise<{ok: boolean, restored?: boolean, file?: string, reason?: string}>}
   */
  async function restoreIfArchived(id) {
    const data = manifest.read();
    const record = data.files?.[id];
    if (!record) return { ok: false, reason: 'aucun fichier au manifeste' };
    if (record.path && existsSync(record.path))
      return { ok: true, restored: false, file: record.path };
    if (!record.archive?.key)
      return { ok: false, reason: 'aucune archive distante pour ce fichier' };
    try {
      const result = await restoreDownloadedFile({
        record,
        file: record.path,
        settings,
      });
      if (!result.ok)
        return { ok: false, reason: result.reason || 'restitution impossible' };
      record.evicted = false;
      record.restoredAt = new Date().toISOString();
      manifest.save(data);
      report.restored({
        id,
        bytes: humanBytes(result.bytes ?? record.bytes),
        file: result.file,
      });
      return { ok: true, restored: true, file: result.file };
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  }

  /**
   * Bring a list of registers back. One result per id, in the given order.
   * The caller prints and decides the exit code.
   */
  async function restoreAll(ids) {
    const results = [];
    for (const id of ids) {
      const entry = BULK_DIRECTORIES.find((candidate) => candidate.id === id) || { id };
      const result = await restoreIfArchived(entry.id);
      if (!result.ok) {
        report.restoreError({ id: entry.id, reason: result.reason });
        results.push({ id: entry.id, ok: false, reason: result.reason });
        continue;
      }
      if (!result.restored) report.alreadyPresent({ id: entry.id });
      results.push({ id: entry.id, ok: true, restored: result.restored });
    }
    return results;
  }

  return { archiveAfterDownload, restoreIfArchived, restoreAll };
}

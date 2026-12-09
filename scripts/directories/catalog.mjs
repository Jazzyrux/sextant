/**
 * Layer 3 — the catalogue and status use case.
 *
 * Reads the catalogue definition and the manifest, computes what each row
 * shows (present, archived or missing), and hands facts to layer 4.
 */
import { existsSync, statSync } from 'node:fs';
import {
  BULK_BLOCKED,
  BULK_DIRECTORIES,
  bulkCoverage,
} from '../../services/starnet/agents/bulkDirectories.js';
import { humanBytes } from './format.mjs';

export function createCatalog({ manifest, report, manifestPath }) {
  function list() {
    report.catalog({
      coverage: bulkCoverage(),
      directories: BULK_DIRECTORIES,
      blocked: BULK_BLOCKED,
    });
  }

  function status() {
    const data = manifest.read();
    const rows = Object.entries(data.files || {}).map(([id, file]) => {
      const exists = existsSync(file.path);
      return {
        id,
        path: file.path,
        sha256: file.sha256 || null,
        size: exists
          ? humanBytes(statSync(file.path).size)
          : file.archive?.key
            ? 'archivé'
            : 'manquant',
      };
    });
    report.status({ manifestPath, files: data.files, rows });
  }

  return { list, status };
}

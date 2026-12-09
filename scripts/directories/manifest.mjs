/**
 * Layer 1 — the manifest file.
 *
 * Reads and writes `<root>/manifest.json`. It returns the stored data; it does
 * not decide what the data means.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function createManifestStore(manifestPath) {
  function read() {
    if (!existsSync(manifestPath)) return { files: {} };
    try {
      return JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      return { files: {} };
    }
  }

  function save(data) {
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(data, null, 2)}\n`);
  }

  return { read, save };
}

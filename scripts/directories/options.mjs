/**
 * Layer 4 — command-line input.
 *
 * Turns argv into one plain options object. No file, no network, no decision
 * about what a command does.
 */
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;
export const DEFAULT_ROOT = resolve('.gev/directories');

export function parseCli(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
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
  return {
    values,
    command,
    targetId,
    root,
    manifestPath: join(root, 'manifest.json'),
    watchPath: join(root, 'watch.json'),
  };
}

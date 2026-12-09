/* Couche 1 — lecture des fichiers de journal et d'état. Aucune décision. */

import fs from 'node:fs';
import path from 'node:path';

import { LOG, STATE_DIR } from '../config.mjs';

export function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function readLog(lines = 40) {
  return tailFile(LOG, lines);
}

export function tailFile(file, lines = 40) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .trimEnd()
      .split(/\r?\n/)
      .slice(-Math.max(1, Math.min(lines, 200)))
      .join('\n');
  } catch {
    return '';
  }
}

export function readWorkerState() {
  return readJsonFile(path.join(STATE_DIR, 'state.json'), null);
}

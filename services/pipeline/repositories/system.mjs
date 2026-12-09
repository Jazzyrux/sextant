/* Couche 1 — lectures du système. Aucune décision métier. */

import fs from 'node:fs';
import path from 'node:path';

export function pidAlive(pid) {
  const numeric = Number(pid);
  if (!Number.isInteger(numeric) || numeric <= 0) return false;
  try {
    process.kill(numeric, 0);
    return true;
  } catch {
    return false;
  }
}

export function diskSpace(target) {
  try {
    const stats = fs.statfsSync(path.parse(target).root);
    return {
      freeBytes: Number(stats.bavail) * Number(stats.bsize),
      totalBytes: Number(stats.blocks) * Number(stats.bsize),
    };
  } catch {
    return null;
  }
}

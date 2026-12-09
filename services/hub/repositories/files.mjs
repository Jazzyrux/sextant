/**
 * Dépôt fichiers du hub — couche 1 : lire et écrire, rien de plus.
 *
 * Le registre et les instantanés sont des fichiers JSON sous HUB_DATA_DIR.
 * La seule décision prise ici est de garder en mémoire un fichier inchangé
 * (mtime identique), ce qui est un détail d'accès, pas une règle métier.
 */

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { FILES } from '../config.mjs';

mkdirSync(FILES.snapshots, { recursive: true });

const stamps = new Map();

export function readJson(file, fallback) {
  try {
    const stat = statSync(file);
    const cached = stamps.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.value;
    const value = JSON.parse(readFileSync(file, 'utf8'));
    stamps.set(file, { mtimeMs: stat.mtimeMs, value });
    return value;
  } catch {
    return fallback;
  }
}

export function snapshotFile(connectionId) {
  return join(FILES.snapshots, `${connectionId}.json`);
}

export function registry() {
  return {
    connections: readJson(FILES.connections, { connections: [] }).connections || [],
    sources: readJson(FILES.sources, { sources: [] }).sources || [],
    layers: readJson(FILES.layers, { layers: [] }).layers || [],
  };
}

const memo = new Map();

export function cachedSnapshot(connectionId) {
  const fromMemo = memo.get(connectionId);
  if (fromMemo) return fromMemo;
  const fromDisk = readJson(snapshotFile(connectionId), null);
  if (fromDisk) memo.set(connectionId, fromDisk);
  return fromDisk;
}

export function writeSnapshot(connectionId, snapshot) {
  mkdirSync(dirname(snapshotFile(connectionId)), { recursive: true });
  writeFileSync(snapshotFile(connectionId), `${JSON.stringify(snapshot, null, 2)}\n`);
  memo.set(connectionId, snapshot);
}

/* Couche 1 — lecture de l'état d'ingestion. Aucune décision métier. */

import { INGEST } from '../config.mjs';
import { readJsonFile } from './logs.mjs';

export function readProgress() {
  return readJsonFile(INGEST.progress, null);
}

export function readSupervisor() {
  return readJsonFile(INGEST.lock, null);
}

export function readArmyRunner() {
  return readJsonFile(INGEST.armyPid, null);
}

export function readArmyState() {
  return readJsonFile(INGEST.armyState, null);
}

/** Le nombre de lignes que les reçus et le lot courant justifient à l'instant. */
export function expectedCnpjRows() {
  const progress = readProgress();
  const current = Number(progress?.current?.sourceRowsAfter);
  if (current) return current;
  const values = Object.values(progress?.files || {})
    .map((file) => Number(file.sourceRowsAfter))
    .filter(Number.isFinite);
  return values.length ? Math.max(...values) : 0;
}

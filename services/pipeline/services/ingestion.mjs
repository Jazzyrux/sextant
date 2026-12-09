/* Couche 3 — cas d'usage de l'ingestion. Compose les couches 1 et 2. */

import { INGEST } from '../config.mjs';
import { batchRate } from '../domain/ingestion.mjs';
import {
  readArmyRunner,
  readArmyState,
  readProgress,
  readSupervisor,
} from '../repositories/ingestion.mjs';
import { measureCnpjCount } from '../repositories/cnpj.mjs';
import { tailFile } from '../repositories/logs.mjs';
import { diskSpace, pidAlive } from '../repositories/system.mjs';

function armyTally(countries, key) {
  const out = { complete: 0, partial: 0, blocked: 0 };
  for (const row of countries) {
    const status = row?.[key]?.status;
    if (status && out[status] !== undefined) out[status] += 1;
  }
  return out;
}

function armies() {
  const runner = readArmyRunner();
  const state = readArmyState();
  const countries = Object.values(state?.countries || {});
  const census = armyTally(countries, 'census');
  // Le serveur ne démarre l'armée qu'avec le double interrupteur legacy ;
  // seul un lanceur détaché peut donc la faire tourner à côté de l'app.
  const inServer =
    process.env.STARNET_LEGACY_LOOPS === '1' &&
    process.env.GEV_ACQUISITION_ARMY !== '0';
  return {
    enabled: pidAlive(runner?.pid) || inServer,
    inServer,
    runner: {
      pid: Number(runner?.pid) || null,
      alive: pidAlive(runner?.pid),
      cycles: Number(runner?.cycles) || 0,
      lastCycleAt: runner?.lastCycleAt || null,
    },
    countries: { ...census, tracked: countries.length },
  };
}

export function ingestionSnapshot() {
  const progress = readProgress();
  const text = progress ? JSON.stringify(progress) : '';
  const files = Object.entries(progress?.files || {}).map(([name, file]) => ({
    name,
    ...file,
    index: Number(file.index ?? 0),
  }));
  files.sort((a, b) => a.index - b.index);
  const current = progress?.current
    ? { ...progress.current, rate: undefined }
    : files.find((file) => file.state !== 'validated') || null;
  const completed = Array.isArray(progress?.completed)
    ? progress.completed.map(Number)
    : [];
  const validated = files.filter(
    (file) => file.state === 'validated' || file.state === 'completed',
  );
  // La file connaît les dix archives ; `files` ne contient que celles déjà
  // touchées. On affiche la file, chaque entrée recouverte par son état réel.
  const queue = Array.isArray(progress?.queue) ? progress.queue : [];
  const byName = new Map(files.map((file) => [file.name, file]));
  const rows = queue.length
    ? queue.map((entry, index) => ({
        name: entry.name,
        index,
        state: 'waiting',
        ...(byName.get(entry.name) || {}),
      }))
    : files;
  const sourceRows = validated
    .map((file) => Number(file.sourceRowsAfter))
    .filter(Number.isFinite);
  const beforeRows = files
    .map((file) => Number(file.sourceRowsBefore))
    .filter(Number.isFinite);
  const insertedTotal = files.reduce(
    (sum, file) => sum + (Number(file.rowsInserted) || 0),
    0,
  );
  const errors = [];
  if (!progress) errors.push('progression illisible');
  if (/ENOENT/.test(text)) errors.push('ENOENT dans la progression');
  for (const file of files)
    if (file.state === 'error')
      errors.push(`${file.name}: ${String(file.error || 'erreur').slice(0, 80)}`);
  const supervisor = readSupervisor();
  return {
    service: 'pipeline-ingestion',
    generatedAt: new Date().toISOString(),
    cnpj: {
      db: INGEST.db,
      downloads: INGEST.downloads,
      progressPath: INGEST.progress,
      total: Number(progress?.queue?.length) || files.length || 10,
      completedCount: completed.length,
      completed,
      currentIndex: Number(progress?.currentIndex ?? 0),
      current: current
        ? {
            index: Number(current.index ?? progress?.currentIndex ?? 0),
            name: current.name,
            state: current.state,
            lineOffset: Number(current.lineOffset) || 0,
            rowsInserted: Number(current.rowsInserted) || 0,
            rowsSkipped: Number(current.rowsSkipped) || 0,
            updatedAt: current.updatedAt || null,
          }
        : null,
      rate: batchRate(
        progress?.current ||
          files.find((file) => file.name === progress?.current?.name),
      ),
      files: rows.map((file) => ({
        index: file.index,
        name: file.name,
        state: file.state || 'waiting',
        lineOffset: Number(file.lineOffset) || 0,
        rowsInserted: Number(file.rowsInserted) || 0,
        rowsSkipped: Number(file.rowsSkipped) || 0,
        sourceRowsBefore: Number(file.sourceRowsBefore) || 0,
        sourceRowsAfter: Number(file.sourceRowsAfter) || 0,
        bytes: Number(file.bytes) || 0,
        sha256: file.sha256 || null,
        archiveRemoved: Boolean(file.archiveRemoved),
        validatedAt: file.validatedAt || file.updatedAt || null,
      })),
      // Le compteur du worker en cours avance lot par lot : c'est la seule
      // attente honnête face à un COUNT qui lit pendant que la chaîne écrit.
      expectedRows:
        Number(progress?.current?.sourceRowsAfter) ||
        (sourceRows.length ? Math.max(...sourceRows) : 0),
      firstSourceRows: beforeRows.length ? Math.min(...beforeRows) : 0,
      insertedTotal,
      errors,
    },
    supervisor: {
      pid: Number(supervisor?.pid) || null,
      alive: pidAlive(supervisor?.pid),
      state: supervisor?.state || null,
      startedAt: supervisor?.startedAt || null,
    },
    armies: armies(),
    disk: diskSpace(INGEST.db),
  };
}

export function ingestionLogTail(lines) {
  return { log: tailFile(INGEST.log, lines) };
}

export function cnpjCount() {
  return measureCnpjCount();
}

#!/usr/bin/env node
/**
 * Une tranche du recensement CKAN.
 *
 * La tranche finit d'elle-même avant cinq minutes et écrit son avancement dans
 * `.gev/pipeline/ckan/progress.json`. Elle choisit sa phase d'après la base :
 *
 *   scan     des portails dont les pages ne sont pas toutes lues ;
 *   examine  des jeux en attente, un par un, écrits chacun avant le suivant ;
 *   online   des jeux sans lieu, dont on lit les deux ressources les plus utiles.
 *
 * La tranche suivante reprend au curseur laissé dans la base. Rien n'est jeté,
 * aucun portail n'est écarté, et il n'y a pas de plafond de jeux.
 *
 *   node scripts/ckan-census-slice.mjs --seconds 200
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  censusFile,
  censusStatus,
  closeCensus,
  examineCensus,
  openCensus,
  probeCensusOnline,
  readSurvey,
  scanCensus,
} from '../services/pipeline/ckanCensus.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const seconds = Math.max(30, Math.min(280, Number(option('--seconds', 200)) || 200));
// La tranche démarre à 32 jeux en vol et monte tant que le débit suit : elle
// garde la concurrence qui a tenu, dans progress.json.
const concurrencyStart = Math.max(1, Number(option('--concurrency', 32)) || 32);
const timeoutMs = Math.max(2000, Number(option('--timeout', 8000)) || 8000);
const chunk = Math.max(20, Number(option('--chunk', 400)) || 400);
const workDir = path.resolve(option('--dir', '.gev/pipeline/ckan'));
const progressFile = path.join(workDir, 'progress.json');
const surveyFile = path.resolve(option('--survey', path.join(workDir, 'survey.json')));
const db = openCensus({ file: option('--file', censusFile()) });
const startedAt = Date.now();
const deadline = startedAt + seconds * 1000;
const left = () => deadline - Date.now();

function readProgress() {
  try {
    return JSON.parse(fs.readFileSync(progressFile, 'utf8'));
  } catch {
    return { schema: 'ckan-slice/1', slices: 0, scan: 0, examine: 0, online: 0 };
  }
}

function writeProgress(state) {
  fs.mkdirSync(workDir, { recursive: true });
  fs.writeFileSync(progressFile, `${JSON.stringify(state, null, 1)}\n`);
}

function portalsToScan() {
  const rows = db.prepare('SELECT * FROM census_portals ORDER BY id').all();
  return rows.filter((row) => {
    const scanned = Number(row.scanned) || 0;
    const announced = Number(row.announced);
    if (!Number.isFinite(announced) || announced <= 0) return row.status !== 'complete' && row.status !== 'error';
    return scanned < announced && row.status !== 'complete';
  });
}

async function main() {
  const before = censusStatus({ db });
  const state = readProgress();
  // Chaque jeu en vol garde ses ressources en mémoire : au-delà de 48, le tas
  // de 6 Go ne suffit plus et la tranche meurt sur une allocation.
  const concurrency = Math.max(concurrencyStart, Math.min(48, Number(state.concurrency) || concurrencyStart));
  state.slices = (Number(state.slices) || 0) + 1;
  state.lastStartedAt = new Date(startedAt).toISOString();
  state.seconds = seconds;
  let phase = 'done';
  let worked = 0;

  const pendingScan = portalsToScan();
  const pendingDatasets = before.byStatus.pending || 0;
  // Base neuve : la table des portails est vide, donc rien ne dit qu'il reste
  // des pages à lire. C'est le premier passage, et il commence par le scan.
  const portalsInDb = Number(db.prepare('SELECT COUNT(*) AS n FROM census_portals').get()?.n) || 0;
  const firstRun = portalsInDb === 0;
  // Les portails qui répondent encore ont la priorité ; ceux qui tombent en
  // panne (504, 429, 502) sont réessayés à chaque tranche, sans bloquer la
  // lecture des jeux déjà découverts.
  if ((pendingScan.length || firstRun) && pendingDatasets === 0) {
    phase = 'scan';
    const survey = readSurvey(surveyFile);
    const result = await scanCensus({
      db,
      survey,
      rows: 1000,
      concurrency: 4,
      budget: { pages: 400, datasets: 250_000, ms: Math.max(15_000, left() - 10_000) },
      onProgress: (event) => {
        if (event.page % 5 === 0)
          process.stderr.write(
            `[scan] ${event.portal} page ${event.page} · ${event.scanned}/${event.announced ?? '?'}\n`,
          );
      },
    });
    worked = result.packages || 0;
    state.scan = (Number(state.scan) || 0) + worked;
  } else if (pendingScan.length && pendingDatasets > 0) {
    // Une petite tranche pour les portails en panne, puis la lecture des jeux.
    phase = 'scan+examine';
    const survey = readSurvey(surveyFile);
    await scanCensus({
      db,
      survey,
      rows: 1000,
      concurrency: 2,
      budget: { pages: 40, datasets: 20_000, ms: 45_000 },
    }).catch(() => null);
    while (left() > 20_000) {
      const result = await examineCensus({ db, limit: chunk, concurrency, datasetTimeoutMs: timeoutMs });
      const done = Number(result.done) || 0;
      worked += done;
      state.examine = (Number(state.examine) || 0) + done;
      if (!done) break;
    }
  } else if (pendingDatasets > 0) {
    phase = 'examine';
    // Des petits lots : chacun s'écrit avant le suivant, et la tranche peut
    // rendre la main sans perdre le travail du lot en cours.
    while (left() > 20_000) {
      const result = await examineCensus({ db, limit: chunk, concurrency, datasetTimeoutMs: timeoutMs });
      const done = Number(result.done) || 0;
      worked += done;
      state.examine = (Number(state.examine) || 0) + done;
      if (!done) break;
      process.stderr.write(
        `[examine] +${done} · connectés ${result.connected || 0} · points ${result.points || 0} · reste ${left()} ms\n`,
      );
    }
  } else if (before.online.remaining > 0) {
    phase = 'online';
    while (left() > 25_000) {
      const result = await probeCensusOnline({
        db,
        limit: 80,
        concurrency: 4,
        timeoutMs: 8000,
        maxResources: 2,
        onProgress: null,
      });
      const done = Number(result.done) || 0;
      worked += done;
      state.online = (Number(state.online) || 0) + done;
      if (!done) break;
      process.stderr.write(`[online] +${done} · connectés ${result.connected || 0}\n`);
    }
  }

  const after = censusStatus({ db });
  const stillScan = portalsToScan().length;
  // Fini veut dire : plus un seul jeu en attente, plus un seul jeu sans lieu à
  // sonder. Un portail définitivement en panne est compté et dit à part.
  // Une base vide n'est pas un recensement fini : il faut au moins un jeu lu,
  // plus aucun jeu en attente et plus aucun jeu sans lieu à sonder.
  const done =
    after.datasets > 0 && (after.byStatus.pending || 0) === 0 && after.online.remaining === 0;
  // Le débit de la tranche règle la concurrence de la suivante : on monte tant
  // que les portails suivent, on redescend quand le réseau sature.
  // Une tranche qui n'a rien pu faire le dit : la boucle du workflow s'arrête
  // au lieu de tourner à vide.
  const stalled = worked === 0 && !done;
  const elapsedSeconds = Math.max(1, (Date.now() - startedAt) / 1000);
  const rate = worked / elapsedSeconds;
  if (phase.includes('examine')) {
    if (rate >= 8 && concurrency < 48) state.concurrency = Math.min(48, concurrency + 8);
    else if (rate < 2 && concurrency > 32) state.concurrency = Math.max(32, Math.round(concurrency / 2));
    else state.concurrency = concurrency;
  }
  Object.assign(state, {
    phase,
    worked,
    rate: Math.round(rate * 100) / 100,
    concurrency: state.concurrency || concurrency,
    done,
    lastEndedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    datasets: after.datasets,
    points: after.points,
    pending: after.byStatus.pending || 0,
    statuses: after.byStatus,
    online: after.online,
    portalsScanning: stillScan,
    portals: after.portals.map((portal) => ({
      id: portal.id,
      scanned: portal.scanned,
      announced: portal.announced,
      status: portal.status,
      error: portal.error || null,
    })),
  });
  writeProgress(state);
  console.log(
    JSON.stringify({
      phase,
      worked,
      done,
      stalled,
      datasets: after.datasets,
      pending: after.byStatus.pending || 0,
      points: after.points,
      portalsScanning: stillScan,
      online: after.online,
      seconds: Math.round((Date.now() - startedAt) / 100) / 10,
    }),
  );
}

try {
  await main();
} finally {
  closeCensus(db);
}

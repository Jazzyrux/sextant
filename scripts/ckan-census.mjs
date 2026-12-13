#!/usr/bin/env node
/**
 * CKAN census CLI.
 *
 *   node scripts/ckan-census.mjs survey      # l'inventaire des portails, écrit
 *   node scripts/ckan-census.mjs scan        # toutes les pages, budget par portail
 *   node scripts/ckan-census.mjs screen      # tri local : géo ou fiche close
 *   node scripts/ckan-census.mjs examine     # jeux en attente, un par un
 *   node scripts/ckan-census.mjs drain       # lecture réseau, budget par portail
 *   node scripts/ckan-census.mjs run         # balayage, tri, fiche, réseau
 *   node scripts/ckan-census.mjs atlas       # un relevé par portail
 *   node scripts/ckan-census.mjs report      # tableau par portail (--write-docs)
 *   node scripts/ckan-census.mjs status
 *   node scripts/ckan-census.mjs sample
 *
 * Options: --file, --survey, --rows, --concurrency, --max-pages, --limit,
 * --max-priority, --json, --loop, --budget-pages, --budget-datasets,
 * --budget-time (secondes), --portal, --write-docs.
 *
 * La lecture réseau n'a pas de plafond de jeux : `drain` va jusqu'au dernier
 * jeu en attente, et s'arrête seulement quand il n'en reste zéro.
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  CKAN_CENSUS_DEFAULT_SURVEY,
  CKAN_CENSUS_PORTAL_BUDGET,
  buildCensusAtlas,
  censusFile,
  censusReport,
  censusReportMarkdown,
  censusSample,
  censusStatus,
  closeCensus,
  examineCensus,
  openCensus,
  readSurvey,
  scanCensus,
  screenCensus,
  writeCensusReportMarkdown,
} from '../services/pipeline/ckanCensus.mjs';

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

function flag(name) {
  return process.argv.includes(name);
}

const file = option('--file', censusFile());
const json = flag('--json');
const concurrency = Number(option('--concurrency', 3)) || 3;
const rows = Number(option('--rows', 1000)) || 1000;
const maxPages = Number(option('--max-pages', 0)) || 0;
// `--limit 0` veut dire « tout » : la passe locale lit la fiche de chaque jeu.
const limitOption = option('--limit', null);
const limit = limitOption === null ? 500 : Math.max(0, Number(limitOption) || 0);
const localOnly = flag('--local');
const maxPriority = Number(option('--max-priority', 0)) || 0;
const loop = flag('--loop');
const portal = option('--portal', null);
// Le budget d'un portail pour une passe. Il s'écrit en base et se relit ici,
// pour que la passe suivante sache ce qui l'a arrêtée.
const budget = {
  pages: Number(option('--budget-pages', CKAN_CENSUS_PORTAL_BUDGET.pages)),
  datasets: Number(option('--budget-datasets', CKAN_CENSUS_PORTAL_BUDGET.datasets)),
  ms: Number(option('--budget-time', CKAN_CENSUS_PORTAL_BUDGET.ms / 1000)) * 1000,
};

function print(value) {
  if (json) console.log(JSON.stringify(value, null, 2));
  else console.log(value);
}

function progressScan(event) {
  console.error(
    `[scan] ${event.portal} page ${event.page} · ${event.scanned}/${event.announced ?? '?'} · ${event.packages} jeux stockés`,
  );
}

function progressExamine(event) {
  if (event.done % 25 === 0 || event.done === 1)
    console.error(
      `[examine] ${event.done} examinés · ${event.connected} connectés · ${event.points} points · dernier ${event.status}`,
    );
}

/**
 * L'inventaire des portails, écrit depuis la liste que l'atlas déclare : aucun
 * portail n'est saisi à la main, et un recensement sur une machine neuve lit
 * les mêmes vingt portails que les sources d'atlas.
 */
async function survey() {
  const { CKAN_CENSUS_PORTALS } = await import('../services/pipeline/atlas/sources.mjs');
  const { CKAN_PORTAL_SOURCE } = await import('../services/pipeline/ckanCensus.mjs');
  const portalOf = new Map(
    Object.entries(CKAN_PORTAL_SOURCE).map(([portal, source]) => [source, portal]),
  );
  const portals = CKAN_CENSUS_PORTALS.map(([source, country, label, base]) => ({
    id: portalOf.get(source) || source,
    label,
    base,
    country,
    ok: true,
    count: null,
    error: null,
  }));
  const file = path.resolve(option('--out', CKAN_CENSUS_DEFAULT_SURVEY));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), method: 'portails déclarés par l’atlas', portals },
      null,
      1,
    ),
  );
  console.log(`${portals.length} portails · ${file}`);
}

async function scan(db) {
  const surveyFile = option('--survey', null);
  const survey = readSurvey(
    surveyFile || path.resolve('.gev/pipeline/ckan/survey.json'),
  );
  const result = await scanCensus({
    db,
    survey,
    rows,
    concurrency,
    maxPages,
    budget,
    onProgress: progressScan,
  });
  if (!json) {
    console.log(
      `Scan : ${result.packages} jeux stockés, ${result.pages} pages, ${result.portals} portails.`,
    );
    for (const outcome of result.budgeted || [])
      if (outcome.error) console.log(`- ${outcome.portal} · ${outcome.status} · ${outcome.error}`);
  } else print(result);
  return result;
}

function screen(db) {
  const result = screenCensus({
    db,
    portal,
    limit: flag('--limit') ? limit : 0,
  });
  if (!json) {
    console.log(
      `Tri : ${result.screened} fiches · ${result.geo} candidates géo · ${result.clear} closes.`,
    );
    for (const entry of result.byPortal || [])
      console.log(
        `- ${entry.portal.padEnd(36)} ${entry.screened} fiches · ${entry.geo} géo · ${entry.clear} closes`,
      );
  } else print(result);
  return result;
}

function report(db) {
  // La sortie de l'atlas porte les points publiés et le repli ; sans elle, le
  // rapport compterait les points de la base et manquerait le repli.
  let atlas = null;
  try {
    atlas = JSON.parse(fs.readFileSync(path.resolve('.gev/pipeline/ckan/atlas.json'), 'utf8'));
  } catch {
    atlas = null;
  }
  if (flag('--write-docs')) {
    const written = writeCensusReportMarkdown({
      db,
      atlas,
      docsPath: option('--docs', 'docs/COUCHES-INDISPONIBLES.md'),
    });
    if (!written.ok) {
      console.error(`Rapport non écrit : ${written.reason}`);
      process.exitCode = 1;
      return written;
    }
    console.log(`Rapport écrit dans ${written.written} · ${written.bytes} octets`);
    if (!json) console.log(censusReportMarkdown(written.report));
    else print(written.report);
    return written;
  }
  const value = censusReport({ db, atlas });
  if (json) print(value);
  else console.log(censusReportMarkdown(value));
  return value;
}

async function examine(db) {
  const result = await examineCensus({
    db,
    portal,
    limit,
    concurrency,
    maxPriority,
    localOnly,
    offline: flag('--offline') || localOnly,
    retry: flag('--retry'),
    statuses: option('--status', null)?.split(',').map((entry) => entry.trim()).filter(Boolean) || null,
    onProgress: progressExamine,
  });
  if (!json) {
    console.log(
      `Examen : ${result.done}/${result.requested} jeux, ${result.connected} connectés, ${result.points} points.`,
    );
    if (result.failures?.length)
      console.log(`Échecs d'écriture : ${result.failures.length}`);
  } else print(result);
  return result;
}

/**
 * La file de lecture réseau, portail par portail, sous le budget écrit. Chaque
 * portail lit son lot puis rend la main : la passe suivante reprend au reste.
 */
async function drain(db) {
  const totals = { portals: 0, read: 0, connected: 0, points: 0, remaining: 0, rounds: 0 };
  // Pas de plafond de jeux, pas de coupure à un compte rond : la passe lit tout
  // ce qui reste, portail par portail, et recommence tant qu'il reste un jeu
  // en attente. Chaque jeu est écrit avant le suivant : un tour coupé reprend
  // exactement là où il s'est arrêté. Une passe qui ne lit rien s'arrête sur la
  // raison écrite, jamais sur un silence.
  for (;;) {
    const portals = db
      .prepare(
        `SELECT portal, COUNT(*) AS count FROM census_datasets
         WHERE status = 'pending' GROUP BY portal ORDER BY count DESC`,
      )
      .all();
    if (!portals.length) break;
    totals.rounds += 1;
    let progress = 0;
    for (const row of portals) {
      const result = await examineCensus({
        db,
        portal: row.portal,
        limit: 0,
        concurrency,
        offline: flag('--offline'),
        onProgress: progressExamine,
      });
      const leftInPortal = db
        .prepare(`SELECT COUNT(*) AS count FROM census_datasets WHERE portal = ? AND status = 'pending'`)
        .get(row.portal);
      totals.portals += 1;
      totals.read += result.done || 0;
      totals.connected += result.connected || 0;
      totals.points += result.points || 0;
      progress += result.done || 0;
      if (!json)
        console.log(
          `- ${row.portal.padEnd(36)} ${result.done}/${row.count} lus · ${result.connected || 0} connectés · ${result.points || 0} points · ${leftInPortal?.count ?? 0} en attente`,
        );
    }
    if (!progress) {
      console.error(
        'Aucun jeu lu dans cette passe : les restants sont bloqués par leur propre raison, écrite en base.',
      );
      break;
    }
  }
  const left = db
    .prepare(`SELECT COUNT(*) AS count FROM census_datasets WHERE status = 'pending'`)
    .get();
  totals.remaining = Number(left?.count) || 0;
  if (json) print(totals);
  else
    console.log(
      `Lecture réseau : ${totals.read} jeux lus, ${totals.connected} connectés, ${totals.points} points, ${totals.remaining} encore en attente.`,
    );
  return totals;
}

async function main() {
  const command = process.argv[2] || 'status';
  if (command === 'survey') {
    await survey();
    return;
  }
  const db = openCensus({ file });
  try {
    if (command === 'scan') {
      await scan(db);
      return;
    }
    if (command === 'examine') {
      await examine(db);
      return;
    }
    if (command === 'screen') {
      screen(db);
      return;
    }
    if (command === 'report') {
      report(db);
      return;
    }
    if (command === 'run') {
      // Le même ordre que la main : balayer, trier, lire la fiche, puis lire
      // les ressources sous budget.
      await scan(db);
      screen(db);
      await examineCensus({ db, limit: 0, concurrency, localOnly: true, offline: true });
      const totals = await drain(db);
      if (loop && totals.remaining > 0)
        console.log(`Reste ${totals.remaining} jeux : relancer la commande les reprend.`);
      return;
    }
    if (command === 'drain') {
      await drain(db);
      return;
    }
    if (command === 'status') {
      const status = censusStatus({ db });
      if (json) return print(status);
      console.log(`Base : ${file}`);
      console.log(
        `Jeux : ${status.datasets} · points : ${status.points.toLocaleString('fr-FR')}`,
      );
      console.log(
        `Statuts : ${Object.entries(status.byStatus)
          .map(([key, value]) => `${key}=${value}`)
          .join(' · ')}`,
      );
      console.log(
        `En ligne : ${status.online.probed} lus · ${status.online.connected} connectés · ${status.online.remaining} no-location restants à sonder`,
      );
      for (const portal of status.portals)
        console.log(
          `- ${portal.id.padEnd(36)} ${String(portal.scanned).padStart(7)}/${portal.announced ?? '?'} · ${portal.status}${portal.error ? ` · ${portal.error}` : ''}`,
        );
      return;
    }
    if (command === 'sample') {
      const sample = censusSample({
        db,
        limit: Number(option('--limit', 20)) || 20,
      });
      if (json) return print(sample);
      for (const row of sample)
        console.log(
          `${row.country || '??'} ${row.lat.toFixed(3)},${row.lon.toFixed(3)} · ${row.title} · ${row.basis} · ${row.url}`,
        );
      return;
    }
    if (command === 'atlas') {
      const result = buildCensusAtlas({
        db,
        outDir: option('--out', '.gev/pipeline/ckan'),
        maxPointsPerPortal: Number(option('--max-points', 0)) || 0,
      });
      fs.writeFileSync(
        path.resolve('.gev/pipeline/ckan/atlas.json'),
        JSON.stringify({ generatedAt: result.generatedAt, sources: result.sources }, null, 1),
      );
      if (json) return print(result);
      for (const source of result.sources)
        console.log(
          `${source.sourceId} · ${source.rows} lignes · ${source.places} lieux · ${source.points} points · ${source.file}`,
        );
      return;
    }
    console.error(`Commande inconnue : ${command}`);
    process.exitCode = 1;
  } finally {
    closeCensus(db);
  }
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
});

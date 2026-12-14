#!/usr/bin/env node
/**
 * La voie lente : les portails qui tombent (504, 502, 429) ou qui ne répondent
 * pas du tout. Ils ont leurs propres tranches, une page à la fois, avec une
 * pause entre deux essais, et n'empêchent pas les autres portails d'avancer.
 *
 *   node scripts/ckan-census-slow.mjs                 # une passe, tous les lents
 *   node scripts/ckan-census-slow.mjs --portal hk     # un seul portail
 *
 * Aucun portail n'est retiré : tant qu'une page manque, la voie lente la
 * redemande.
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  censusFile,
  censusStatus,
  closeCensus,
  openCensus,
  readSurvey,
  scanCensus,
} from '../services/pipeline/ckanCensus.mjs';

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const workDir = path.resolve(option('--dir', '.gev/pipeline/ckan'));
const surveyFile = path.resolve(option('--survey', path.join(workDir, 'survey.json')));
const only = option('--portal', null);
const pauseMs = Math.max(0, Number(option('--pause', 45_000)) || 0);
const pages = Math.max(1, Number(option('--pages', 3)) || 3);
const db = openCensus({ file: option('--file', censusFile()) });
const stateFile = path.join(workDir, 'slow.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return { schema: 'ckan-slow/1', passes: 0, portals: {} };
  }
}

function writeState(state) {
  fs.mkdirSync(workDir, { recursive: true });
  fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 1)}\n`);
}

function unfinished() {
  return censusStatus({ db }).portals.filter((portal) => {
    if (only) return portal.id === only;
    if (portal.status === 'complete') return false;
    const announced = Number(portal.announced);
    if (!Number.isFinite(announced) || announced <= 0) return true;
    return Number(portal.scanned) < announced;
  });
}

async function main() {
  const survey = readSurvey(surveyFile);
  const portals = Array.isArray(survey) ? survey : survey.portals || [];
  const state = readState();
  state.passes = (Number(state.passes) || 0) + 1;
  state.lastPassAt = new Date().toISOString();
  const results = [];
  for (const portal of unfinished()) {
    const entry = portals.find((item) => item.id === portal.id);
    if (!entry) continue;
    const before = Number(portal.scanned) || 0;
    const outcome = await scanCensus({
      db,
      survey: [entry],
      rows: 1000,
      concurrency: 1,
      budget: { pages, datasets: 100_000, ms: 120_000 },
      onProgress: null,
    }).catch((error) => ({ error: String(error?.message || error) }));
    const after = censusStatus({ db }).portals.find((item) => item.id === portal.id);
    const scanned = Number(after?.scanned) || before;
    results.push({ portal: portal.id, before, after: scanned, status: after?.status, error: after?.error || null });
    state.portals[portal.id] = {
      scanned,
      announced: after?.announced ?? null,
      status: after?.status || null,
      lastError: after?.error || null,
      lastTryAt: new Date().toISOString()
    };
    writeState(state);
    process.stderr.write(`[lent] ${portal.id} ${before} → ${scanned} · ${after?.status}\n`);
    if (pauseMs) await sleep(pauseMs);
  }
  const remaining = unfinished().map((portal) => portal.id);
  writeState(state);
  console.log(JSON.stringify({ pass: state.passes, results, remaining }, null, 1));
  return remaining.length === 0;
}

try {
  await main();
} finally {
  closeCensus(db);
}

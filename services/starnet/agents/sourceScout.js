/**
 * The source scout: a small, persistent agent that asks open-data portals what
 * company datasets they publish, then records the new candidates for review.
 *
 * It is not a crawler and it does not bypass a form, a key or a paywall. It
 * searches metadata, deduplicates against the previous pass, and reports what
 * changed. A human still promotes a candidate after checking its licence.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  CKAN_PORTALS,
  DISCOVERY_TERMS,
  candidateKey,
  discoverSources,
  probeDiscovered,
} from './sourceDiscovery.js';
import { enqueueVisualTargets } from './visualScraper.js';

export const SCOUT_STATE_FILE = '.gev/discovery/scout-state.json';

export function scoutStatePath(
  file = process.env.GEV_SCOUT_STATE || SCOUT_STATE_FILE,
) {
  return resolve(file);
}

export function readScoutState(file) {
  const path = scoutStatePath(file);
  if (!existsSync(path)) return { runs: 0, candidates: [], lastRunAt: null };
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { runs: 0, candidates: [], lastRunAt: null };
  }
}

function writeScoutState(state, file) {
  const path = scoutStatePath(file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
  return path;
}

/**
 * One scout pass. The caller can inject a fetch implementation; the real CLI
 * uses the global fetch and the public CKAN portals.
 */
export async function runSourceScout({
  fetchImpl = fetch,
  portals = CKAN_PORTALS,
  terms = DISCOVERY_TERMS,
  probe = false,
  probeLimit = 10,
  stateFile,
  visualQueueFile,
  enqueueVisual = true,
  timeoutMs = 20_000,
} = {}) {
  const previous = readScoutState(stateFile);
  const previousKeys = new Set(
    (previous.candidates || []).map((candidate) => candidateKey(candidate)),
  );
  const report = await discoverSources({
    portals,
    terms,
    fetchImpl,
    timeoutMs,
  });
  let candidates = report.candidates;
  if (probe && candidates.length) {
    const limit = Math.max(1, Math.min(Number(probeLimit) || 10, 50));
    const probed = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < Math.min(limit, candidates.length)) {
        const candidate = candidates[cursor];
        cursor += 1;
        probed.push(await probeDiscovered(candidate, { fetchImpl, timeoutMs }));
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    candidates = [
      ...candidates.slice(0, limit).map((candidate, index) => {
        const match = probed.find(
          (entry) => candidateKey(entry) === candidateKey(candidate),
        );
        return match || candidate;
      }),
      ...candidates.slice(limit),
    ];
  }
  const fresh = candidates.filter(
    (candidate) => !previousKeys.has(candidateKey(candidate)),
  );
  // A candidate with no downloadable file is not useless: if it has a public
  // HTML surface, queue it for the bounded visual extractor. This is a trigger,
  // not a promise that the page contains a table; the worker records what it
  // actually found and sends maps/charts to visual review.
  const visual = enqueueVisual
    ? enqueueVisualTargets(candidates, {
        file: visualQueueFile,
        stateFile,
      })
    : { queued: 0, skipped: 0, tasks: [] };
  const state = {
    runs: (previous.runs || 0) + 1,
    lastRunAt: new Date().toISOString(),
    nextRunAt: null,
    candidates,
    fresh: fresh.map((candidate) => candidateKey(candidate)),
    newCandidates: fresh.length,
    probed: candidates.filter((candidate) => candidate.probe?.ok).length,
    errors: report.errors,
    portals: report.portals,
    terms: report.terms,
    visualQueued: visual.queued,
    visualCandidates: visual.tasks.filter((task) => task.status === 'queued')
      .length,
  };
  writeScoutState(state, stateFile);
  return { report: { ...report, candidates }, state, visual };
}

export function scoutStatus(file) {
  const state = readScoutState(file);
  return {
    available: true,
    runs: state.runs || 0,
    lastRunAt: state.lastRunAt || null,
    nextRunAt: state.nextRunAt || null,
    candidates: state.candidates?.length || 0,
    newCandidates: state.newCandidates || 0,
    probed: state.probed || 0,
    errors: state.errors?.length || 0,
    note: 'Métadonnées CKAN uniquement ; aucune promotion automatique, licence à vérifier.',
  };
}

export function scoutCandidates(file) {
  return readScoutState(file).candidates || [];
}

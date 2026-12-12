/* Couche 1 — la file d'intégration sur disque. Aucune décision métier.
 *
 * Un travail, un fichier : `jobs/<source>.json`. Deux exécutions qui lisent
 * deux sources différentes n'écrivent donc jamais le même fichier, et aucune
 * mise à jour n'en écrase une autre.
 *
 * Le bail est un fichier créé en exclusivité (`wx`) : deux exécutions qui
 * tentent la même source au même instant ne peuvent pas réussir toutes les
 * deux. Un bail périmé se reprend ; un bail vivant se respecte.
 *
 * Les résultats vivent à part, `results/<source>.json`, et s'écrivent AVANT
 * l'état « lu » : un travail ne sort jamais de « en cours » sans un résultat
 * déjà sur le disque.
 */

import fs from 'node:fs';
import path from 'node:path';

import { STATE_DIR } from '../config.mjs';
import {
  DEFAULT_LEASE_MS,
  bailExpiryMs,
  canClaim,
  slugSource,
} from '../domain/integration.mjs';

export const INTEGRATION_DIR = path.join(STATE_DIR, 'integration');

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Le magasin de la file. Le service en utilise un seul ; un test en ouvre un
 * sur un dossier à lui, et n'écrit donc jamais dans `.gev`.
 */
export function createIntegrationStore({ dir = INTEGRATION_DIR } = {}) {
  const jobsDir = path.join(dir, 'jobs');
  const resultsDir = path.join(dir, 'results');
  const claimsDir = path.join(dir, 'claims');
  const jobPath = (source) => path.join(jobsDir, `${slugSource(source)}.json`);
  const resultPath = (source) => path.join(resultsDir, `${slugSource(source)}.json`);
  const claimPath = (source) => path.join(claimsDir, `${slugSource(source)}.lock`);

  function readJob(source) {
    return readJson(jobPath(source));
  }

  /** Les travaux, relus sur le disque : le compte ne vient pas d'ailleurs. */
  function listJobs() {
    let names = [];
    try {
      names = fs.readdirSync(jobsDir).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => readJson(path.join(jobsDir, name)))
      .filter(Boolean);
  }

  function writeJob(job) {
    if (!job?.source) throw new Error('un travail demande une source');
    writeJsonAtomic(jobPath(job.source), job);
    return job;
  }

  function writeResult(result) {
    if (!result?.source) throw new Error('un résultat demande une source');
    writeJsonAtomic(resultPath(result.source), result);
    return result;
  }

  function readResult(source) {
    return readJson(resultPath(source));
  }

  /**
   * Prend le bail d'une source. Rend le bail, ou la raison du refus quand une
   * autre exécution le tient encore.
   */
  function claim({ source, owner = 'pipeline', at, leaseMs = DEFAULT_LEASE_MS }) {
    const id = slugSource(source);
    if (!id) return { ok: false, code: 'SOURCE_INVALIDE', message: 'source vide.' };
    const job = readJob(id);
    if (!job)
      return { ok: false, code: 'SOURCE_ABSENTE', message: 'travail inconnu dans la file.' };
    const nowMs = Number.isFinite(Date.parse(String(at))) ? Date.parse(String(at)) : Date.now();
    // La règle d'état s'applique avant tout bail : un travail lu, refusé ou en
    // échec ne se lit pas ici, il se relance d'abord.
    const verdict = canClaim(job, { now: nowMs, leaseMs });
    if (!verdict.ok) return verdict;
    fs.mkdirSync(claimsDir, { recursive: true });
    const file = claimPath(id);
    const lease = { owner, at: new Date(nowMs).toISOString(), expiresAt: nowMs + leaseMs };

    const take = () => {
      const handle = fs.openSync(file, 'wx');
      try {
        fs.writeFileSync(handle, `${JSON.stringify({ source: id, ...lease }, null, 2)}\n`, 'utf8');
      } finally {
        fs.closeSync(handle);
      }
    };

    try {
      take();
    } catch (error) {
      if (error?.code !== 'EEXIST')
        return {
          ok: false,
          code: 'BAIL_IMPOSSIBLE',
          message: String(error?.message || error).slice(0, 200),
        };
      const held = readJson(file);
      const expiresAt = bailExpiryMs(held);
      if (expiresAt > nowMs)
        return {
          ok: false,
          code: 'DEJA_EN_COURS',
          message: `une autre exécution lit cette source (bail tenu par ${held?.owner || 'un autre agent'}).`,
          bail: held,
        };
      // Bail périmé : l'exécution qui le tenait est morte, la source reprend.
      try {
        fs.rmSync(file, { force: true });
        take();
      } catch (again) {
        return {
          ok: false,
          code: 'DEJA_EN_COURS',
          message: String(again?.message || again).slice(0, 200),
        };
      }
    }
    return { ok: true, bail: { ...lease, source: id } };
  }

  /** Rend le bail. Un bail tenu par un autre n'est jamais retiré. */
  function release({ source, owner = 'pipeline' }) {
    const file = claimPath(source);
    const held = readJson(file);
    if (held && held.owner !== owner) return { ok: false, code: 'BAIL_TIERS' };
    fs.rmSync(file, { force: true });
    return { ok: true };
  }

  return {
    dir,
    jobsDir,
    resultsDir,
    claimsDir,
    jobPath,
    resultPath,
    claimPath,
    readJob,
    listJobs,
    writeJob,
    writeResult,
    readResult,
    claim,
    release,
  };
}

export const integrationStore = createIntegrationStore();

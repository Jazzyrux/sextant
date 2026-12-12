/* Couche 3 — la file d'intégration, et son seul cas d'usage : amener une source
 * qualifiée jusqu'à un relevé de couche servi.
 *
 * La lecture et l'écriture d'un relevé existent déjà une fois : le publieur de
 * relevés (`scripts/build-layer-snapshots.mjs`) interroge le lecteur déclaré
 * par l'entrée et écrit `public/data/layers/<id>.json` avec l'index. La file ne
 * réécrit donc ni la lecture ni l'écriture : elle prend le bail, appelle ce
 * publieur pour une source, et enregistre ce qu'il a réellement produit.
 *
 * Un refus est une observation : le publieur qui ne sait pas lire la source ici
 * le dit, et son mot devient le motif daté du travail. Une panne (le publieur
 * absent, une source muette) est un échec, avec l'erreur réelle.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { ATLAS_BY_ID, atlasSourceLayer } from '../atlas/runtime.mjs';
import { ROOT } from '../config.mjs';
import {
  JOB_LABELS,
  JOB_STATES,
  applyEvent,
  checkResult,
  countsOf,
  jobForSource,
  slugSource,
} from '../domain/integration.mjs';
import { integrationStore } from '../repositories/integration.mjs';
import { SNAPSHOT_DIR } from './qualification.mjs';

const execFileAsync = promisify(execFile);
export const LAYERS_DIR = path.join(ROOT, 'public', 'data', 'layers');
export const PUBLISHER = path.join(ROOT, 'scripts', 'build-layer-snapshots.mjs');
const PUBLISH_TIMEOUT_MS = 240000;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function lastLine(text) {
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
}

/**
 * Le publieur d'une source, et ce qu'il a écrit.
 *
 * Il refuse une source qu'aucun lecteur ne lit ici (« couche non lisible ici »)
 * avant tout réseau : c'est un refus, pas une panne. Toute autre sortie non
 * nulle est une erreur réelle, renvoyée telle quelle.
 */
export async function publishLayer({ source }) {
  const id = slugSource(source);
  // Le publieur a deux modes, une seule écriture : `--id` pour une entrée du
  // registre des flux, `--atlas` pour une source d'atlas (GeoJSON, CSV, WFS,
  // protobuf). La file choisit le mode, elle ne réécrit ni la lecture ni le
  // fichier.
  const mode = atlasSourceLayer(id) ? '--atlas' : '--id';
  let stdout = '';
  try {
    const run = await execFileAsync(process.execPath, [PUBLISHER, mode, id], {
      cwd: ROOT,
      timeout: PUBLISH_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
    });
    stdout = String(run.stdout || '');
  } catch (error) {
    const stderr = String(error?.stderr || '');
    const message = lastLine(stderr) || lastLine(error?.message) || 'publieur muet';
    if (/couche non lisible ici/i.test(stderr))
      return { ok: false, refus: true, message };
    throw new Error(message);
  }
  // Un refus du mode atlas sort sur la sortie standard : `refus <id> : <motif>`.
  const refus = new RegExp(`^refus ${id} : (.+)$`, 'm').exec(stdout);
  if (refus) return { ok: false, refus: true, message: refus[1].trim() };
  const releve = readJson(path.join(LAYERS_DIR, `${id}.json`));
  if (!releve || releve.ok !== true)
    throw new Error(
      `le publieur n’a écrit aucun relevé pour ${id}${stdout ? ` (${lastLine(stdout)})` : ''}`,
    );
  return releve;
}

export function createIntegration({
  store = integrationStore,
  publish = publishLayer,
  now = () => new Date().toISOString(),
  snapshotDir = SNAPSHOT_DIR,
  layersDir = LAYERS_DIR,
} = {}) {
  /** Les sources que la couche sert déjà : leur relevé est publié. */
  function servedIds() {
    const index = readJson(path.join(layersDir, 'index.json'));
    return new Set((index?.layers || []).map((row) => row.id));
  }

  /**
   * Ajoute des travaux depuis la qualification publiée. Un travail déjà dans la
   * file n'est ni recréé ni remis en attente : la file est idempotente.
   */
  function enqueue({ sources = null } = {}) {
    const at = now();
    const index = readJson(path.join(snapshotDir, 'index.json'));
    if (!index || !Array.isArray(index.sources))
      return {
        ok: false,
        code: 'QUALIFICATION_ABSENTE',
        message: `aucun instantané de qualification lisible dans ${snapshotDir}.`,
      };
    const wanted = Array.isArray(sources) && sources.length
      ? new Set(sources.map(slugSource))
      : null;
    const served = servedIds();
    const compte = { lus: 0, crees: 0, refus: 0, deja: 0, horsQualification: 0 };
    const jobs = [];
    const refuses = [];
    for (const row of index.sources) {
      const id = slugSource(row?.source);
      if (!id) continue;
      if (wanted && !wanted.has(id)) continue;
      if (row.statut !== 'qualifie') {
        compte.horsQualification += 1;
        continue;
      }
      const known = store.readJob(id);
      if (known) {
        compte.deja += 1;
        jobs.push(known);
        continue;
      }
      const fiche = readJson(path.join(snapshotDir, `${id}.json`));
      // Un indicateur d'atlas n'est pas une source : il agrège des sources.
      // Le travail dit lesquelles, au lieu de promettre une lecture impossible.
      const indicator = ATLAS_BY_ID.get(id);
      if (indicator) {
        const sources = (indicator.sourceLevels || [])
          .map((level) => level.layerId)
          .filter(Boolean);
        const job = store.writeJob({
          ...jobForSource({ source: id, fiche, at }).job,
          statut: 'refuse',
          motif: `indicateur d’atlas, pas une source : ses sources sont ${sources.join(', ') || 'inconnues'} (constaté le ${at}).`,
        });
        jobs.push(job);
        compte.refus += 1;
        refuses.push({ source: id, code: 'INDICATEUR', message: job.motif });
        continue;
      }
      const verdict = jobForSource({
        source: id,
        fiche,
        at,
        served: served.has(id),
      });
      if (!verdict.ok) {
        compte.refus += 1;
        refuses.push({ source: id, code: verdict.code, message: verdict.message });
        continue;
      }
      const written = store.writeJob(verdict.job);
      jobs.push(written);
      if (written.statut === 'refuse') {
        compte.refus += 1;
        refuses.push({ source: id, code: 'RELEVE_DEJA_PUBLIE', message: written.motif });
      } else {
        compte.crees += 1;
      }
    }
    compte.lus = jobs.length;
    return {
      ok: true,
      at,
      compte,
      counts: countsOf(store.listJobs()),
      refuses,
      jobs,
    };
  }

  function queue() {
    const jobs = store.listJobs();
    return {
      ok: true,
      at: now(),
      counts: countsOf(jobs),
      labels: JOB_LABELS,
      states: JOB_STATES,
      jobs,
    };
  }

  function job(source) {
    const id = slugSource(source);
    const found = store.readJob(id);
    if (!found)
      return { ok: false, code: 'SOURCE_ABSENTE', message: `aucun travail pour ${id}.` };
    return { ok: true, job: found, result: store.readResult(id) };
  }

  /**
   * La couche servie, et sa fiche : la source, sa licence, la date de lecture,
   * la forme et le compte réel du relevé publié.
   */
  function layer(source) {
    const id = slugSource(source);
    const releve = readJson(path.join(layersDir, `${id}.json`));
    if (!releve)
      return {
        ok: false,
        code: 'COUCHE_ABSENTE',
        message: `aucun relevé publié pour ${id} : la couche ne sert pas de données.`,
      };
    const index = readJson(path.join(layersDir, 'index.json'));
    const row = (index?.layers || []).find((entry) => entry.id === id) || null;
    const known = store.readJob(id);
    return {
      ok: true,
      id,
      couche: {
        fichier: `public/data/layers/${id}.json`,
        index: row,
        source: releve.sourceUrl || known?.url || null,
        licence: releve.license || known?.licence || null,
        attribution: releve.attribution || null,
        lueLe: releve.readAt ?? null,
        ecriteLe: releve.snapshot?.writtenAt || index?.writtenAt || null,
        forme: releve.unit || null,
        compte: releve.count ?? null,
        points: Array.isArray(releve.points) ? releve.points.length : 0,
      },
      job: known,
      resultat: store.readResult(id),
    };
  }

  function retry(source) {
    const id = slugSource(source);
    const found = store.readJob(id);
    if (!found)
      return { ok: false, code: 'SOURCE_ABSENTE', message: `aucun travail pour ${id}.` };
    const verdict = applyEvent(found, { type: 'retry', at: now() });
    if (!verdict.ok) return verdict;
    return { ok: true, job: store.writeJob(verdict.job) };
  }

  /**
   * Exécute un travail : bail, lecture, résultat écrit, puis état. Un travail
   * qui ne lit rien ne sort jamais « en cours » : il passe « en échec » avec
   * l'erreur, ou « refusé » avec le motif du publieur.
   */
  async function run({ source = '', owner = 'pipeline' } = {}) {
    let id = slugSource(source);
    let pending = null;
    if (!id) {
      pending = store.listJobs().find((entry) => entry.statut === 'en-attente') || null;
      if (!pending)
        return {
          ok: false,
          code: 'FILE_VIDE',
          message: 'aucun travail en attente : ajoutez des travaux depuis la qualification.',
        };
      id = pending.source;
    }
    const at = now();
    const claimed = store.claim({ source: id, owner, at });
    if (!claimed.ok) return claimed;
    // Le bail pris devient l'état « en cours » : le travail dit qui le lit et
    // jusqu'à quand, au lieu de le laisser croire à une simple attente.
    const taken = applyEvent(store.readJob(id), {
      type: 'claim',
      owner,
      at,
      leaseMs: claimed.bail ? Date.parse(claimed.bail.expiresAt) - Date.parse(at) : undefined,
    });
    if (!taken.ok) {
      store.release({ source: id, owner });
      return taken;
    }
    const jobNow = store.writeJob(taken.job);
    try {
      const releve = await publish({ source: id, job: jobNow });
      if (releve?.ok !== true) {
        const refused = Boolean(releve?.refus);
        const verdict = applyEvent(jobNow, {
          type: refused ? 'refuse' : 'fail',
          at: now(),
          ...(refused
            ? { motif: releve?.message || 'le publieur a refusé la source' }
            : { error: releve?.message || 'lecture sans résultat' }),
        });
        if (!verdict.ok) return verdict;
        const written = store.writeJob(verdict.job);
        return {
          ok: false,
          code: refused ? 'SOURCE_REFUSEE' : 'LECTURE_EN_ECHEC',
          message: written.motif || written.erreur || 'la lecture n’a rien donné',
          job: written,
        };
      }
      const result = {
        source: id,
        count: Number(releve.count),
        unit: releve.unit || null,
        readAt: releve.readAt ?? now(),
        licence: releve.license || null,
        attribution: releve.attribution || null,
        sourceUrl: releve.sourceUrl || null,
        points: Array.isArray(releve.points) ? releve.points.length : 0,
        file: `public/data/layers/${id}.json`,
        releveLe: now(),
      };
      const checked = checkResult(result);
      if (!checked.ok)
        throw new Error(`relevé inutilisable : ${checked.message}`);
      // Le résultat d'abord : un travail ne sort de « en cours » qu'une fois
      // son résultat sur le disque.
      store.writeResult(checked.result);
      const verdict = applyEvent(jobNow, { type: 'settle', at: now(), result });
      if (!verdict.ok) return verdict;
      return { ok: true, job: store.writeJob(verdict.job), result };
    } catch (error) {
      const verdict = applyEvent(jobNow, {
        type: 'fail',
        at: now(),
        error: String(error?.message || error),
      });
      if (!verdict.ok) return verdict;
      return {
        ok: false,
        code: 'LECTURE_EN_ECHEC',
        message: String(error?.message || error),
        job: store.writeJob(verdict.job),
      };
    } finally {
      store.release({ source: id, owner });
    }
  }

  return { enqueue, queue, job, layer, retry, run, store };
}

export const integrationService = createIntegration();

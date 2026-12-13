/* Couche 5 — configuration. Aucune décision, aucune entrée/sortie. */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
export const STATIC = path.join(ROOT, 'services', 'pipeline', 'static');
export const SHARED = path.join(ROOT, 'services', 'shared');
export const STATE_DIR = path.join(ROOT, '.gev', 'pipeline');
export const LOG = path.join(ROOT, '.gev', 'pipeline.log');
// L'ingestion en bloc vit hors du service : un superviseur détaché écrit sa
// progression sur D:, un worker insère dans SQLite. Cette page ne fait que
// lire ces fichiers — elle ne pilote rien et ne peut donc pas casser la chaîne.
const CENSUS_DIR = path.resolve(
  process.env.CNPJ_DOWNLOAD_DIR || 'D:/sextant-db/downloads',
);
export const INGEST = {
  db: path.resolve(process.env.CNPJ_DB || 'D:/sextant-db/census-cnpj.sqlite'),
  downloads: CENSUS_DIR,
  progress: path.resolve(
    process.env.CNPJ_PROGRESS || path.join(CENSUS_DIR, '.cnpj-progress.json'),
  ),
  lock: path.resolve(
    process.env.CNPJ_LOCK || path.join(CENSUS_DIR, '.cnpj-supervisor.pid.json'),
  ),
  log: path.resolve(
    process.env.CNPJ_LOG || 'D:/sextant-db/.gev-logs/cnpj-supervisor.log',
  ),
  armyPid: path.resolve(
    process.env.GEV_ACQUISITION_PID ||
      'D:/sextant-db/.gev-logs/acquisition-army.pid.json',
  ),
  armyState: path.join(ROOT, '.gev', 'agents', 'country-acquisition.json'),
  armyLog: path.resolve(
    process.env.GEV_ACQUISITION_LOG ||
      'D:/sextant-db/.gev-logs/acquisition-army.log',
  ),
};
export const HOST = process.env.GEV_PIPELINE_HOST || '127.0.0.1';
// A host platform (Railway, Render) injects `PORT` and nothing else: it wins
// over the service's own default, like any 12-factor port.
export const PORT =
  Number(process.env.GEV_PIPELINE_PORT || process.env.PORT) || 4190;
export const STARNET_URL = (
  process.env.GEV_STARNET_URL ||
  process.env.GEV_MINE_URL ||
  'http://127.0.0.1:4180'
).replace(/\/+$/, '');
// The pipeline worker is a legacy autonomous loop. The runtime enqueues
// `pipeline.step` jobs instead; this only comes back with the single legacy
// switch, and can still be disabled explicitly with GEV_PIPELINE_WORKER=0.
export const WORKER =
  process.env.STARNET_LEGACY_LOOPS === '1' &&
  process.env.GEV_PIPELINE_WORKER !== '0';
export const SEXTANT_URL = (
  process.env.GEV_SEXTANT_URL || 'http://127.0.0.1:4173'
).replace(/\/+$/, '');

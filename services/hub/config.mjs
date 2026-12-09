/**
 * Configuration du hub — couche 5 : aucune décision, seulement l'environnement.
 *
 * Chaque valeur vient de l'environnement et garde son défaut historique :
 * un déploiement qui ne pose rien doit obtenir exactement le même hub.
 */

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

export const DATA_DIR = resolve(
  process.env.HUB_DATA_DIR ||
    process.env.SEXTANT_HUB_DIR ||
    join(process.env.SEXTANT_DATA_ROOT || join(ROOT, '.gev', 'hub')),
);

export const HOST = process.env.HUB_HOST || '127.0.0.1';
export const PORT = Number(process.env.HUB_PORT || 4310);
export const TOKEN = process.env.HUB_TOKEN || '';

export const ALLOWED_ORIGINS = (
  process.env.HUB_ALLOW_ORIGINS ||
  'http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:4301,http://localhost:4301'
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

export const SNAPSHOT_TTL_MS = Number(process.env.HUB_SNAPSHOT_TTL_MS || 600_000);
export const MAX_ROWS = Number(process.env.HUB_MAX_ROWS || 20_000);

export const FILES = {
  connections: join(DATA_DIR, 'connections.json'),
  sources: join(DATA_DIR, 'sources.json'),
  layers: join(DATA_DIR, 'layers.json'),
  snapshots: join(DATA_DIR, 'snapshots'),
};

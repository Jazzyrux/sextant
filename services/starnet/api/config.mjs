/**
 * Configuration du service StarNet — couche 5 (façade) : aucune règle métier.
 * Les valeurs viennent de l'environnement, une seule fois, au chargement.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

export const HOST =
  process.env.GEV_STARNET_HOST || process.env.GEV_MINE_HOST || '127.0.0.1';

// A host platform (Railway, Render) injects `PORT` and nothing else.
export const PORT =
  Number(
    process.env.GEV_STARNET_PORT ||
      process.env.GEV_MINE_PORT ||
      process.env.PORT,
  ) || 4180;

export const PRODUCE_TIMEOUT_MS = 240_000;

/**
 * Un préfixe, un chargeur : `/api/intel` ne paie jamais pour les agents macro,
 * et `/api/macro` ne paie que lorsqu'il est réellement appelé.
 */
export const PROVIDERS = Object.freeze([
  { prefix: '/api/macro', load: () => import('../providers/macro.js').then((module) => module.macroProxy()) },
  { prefix: '/api/businesses', load: () => import('../providers/businesses.js').then((module) => module.businessesProxy()) },
  { prefix: '/api/intel', load: () => import('../providers/intel.js').then((module) => module.intelProxy()) },
  { prefix: '/api/platform', load: () => import('../providers/platform.js').then((module) => module.platformProxy()) },
  { prefix: '/api/admin', load: () => import('../providers/admin-connections.js').then((module) => module.adminConnectionsPlugin()) },
]);

/**
 * Couche 3 — composer les faits du /health web. Aucune écriture de réponse.
 */

import { serviceHealth } from '../../shared/build.mjs';
import { STARTED_AT, appVersion, voiceState } from '../config.mjs';
import { probe } from '../repositories/probes.mjs';

export async function healthBody({ root, commit }) {
  const [registers, starnet, pipeline] = await Promise.all([
    probe('registers', process.env.HUB_URL || process.env.GEV_HUB_URL),
    probe('starnet', process.env.GEV_STARNET_URL),
    probe('pipeline', process.env.GEV_PIPELINE_URL),
  ]);
  // Le web répond ici même : c'est un fait, pas une sonde réseau qui
  // s'appellerait elle-même.
  const webCheckedAt = new Date().toISOString();
  return {
    // `version` keeps its deployed-commit meaning; `packageVersion` and
    // `build.builtAt` name the package and the image date.
    ...serviceHealth('sextant-app'),
    version: appVersion(commit),
    packageVersion: serviceHealth('sextant-app').version,
    commit,
    startedAt: STARTED_AT.toISOString(),
    uptimeSeconds: Math.round((Date.now() - STARTED_AT.getTime()) / 1000),
    node: process.version,
    services: {
      web: {
        status: 'up',
        source: 'vite-preview',
        root,
        checkedAt: webCheckedAt,
        lastContactAt: webCheckedAt,
      },
      api: { status: 'up', source: 'vite-middleware', prefix: '/api' },
      registers,
      voice: voiceState(),
      realtime: voiceState(),
      starnet,
      pipeline,
    },
  };
}

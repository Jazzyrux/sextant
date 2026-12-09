/**
 * Couche 3 — composer les faits du /health web. Aucune écriture de réponse.
 */

import { STARTED_AT, appVersion, voiceState } from '../config.mjs';
import { probe } from '../repositories/probes.mjs';

export async function healthBody({ root, commit }) {
  const [registers, starnet, pipeline] = await Promise.all([
    probe('registers', process.env.HUB_URL || process.env.GEV_HUB_URL),
    probe('starnet', process.env.GEV_STARNET_URL),
    probe('pipeline', process.env.GEV_PIPELINE_URL),
  ]);
  return {
    ok: true,
    service: 'sextant-app',
    version: appVersion(commit),
    commit,
    startedAt: STARTED_AT.toISOString(),
    uptimeSeconds: Math.round((Date.now() - STARTED_AT.getTime()) / 1000),
    node: process.version,
    services: {
      web: { status: 'up', source: 'vite-preview', root },
      api: { status: 'up', source: 'vite-middleware', prefix: '/api' },
      registers,
      voice: voiceState(),
      realtime: voiceState(),
      starnet,
      pipeline,
    },
  };
}

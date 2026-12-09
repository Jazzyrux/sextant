/**
 * Couche 4 — interface. Les routes `/api/cctv` et rien d'autre.
 *
 * Chaque branche lit la requête, appelle une couche basse (catalogue, cache,
 * santé, transport) et écrit la réponse. Aucun calcul de forme ici : il vient
 * de `shape.js`.
 */
import { quebec511VideoUrl, quebecBrowserVideoEnabled } from './quebec.js';
import { normalizeFeedType, isVideoFeedType } from './normalize.js';
import {
  buildSyntheticCctvSvg,
  cctvLiveMediaType,
  proxyMediaResponse,
  fetchCctvImageFromUpstream,
  fetchTxdotSnapshot,
  fetchCctvMediaUpstream,
  watchDownstreamClose,
} from './media.js';
import { sanitizeCctvRangeHeader } from './range.js';
import { admitSameSiteKeyless } from '../common/same-site.js';
import { PROXY_SIGNALS } from '../../../src/localRequestGate.mjs';
import { isMlitRiverAdjustmentImage } from './worldCameras.js';
import { ottawaAuthorizedFrameUrl } from './ottawa.js';
import { streetViewFallback } from './streetview.js';
import {
  buildStreamPayload,
  frameQuery,
  parseMediaPath,
  fallbackStatus,
} from './shape.js';

export function installCctvRoutes(
  server,
  { getCctvSources, health, frameCache, puller },
) {
  server.httpServer?.on('close', () => {
    puller.shutdown();
  });

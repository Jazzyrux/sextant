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
  server.middlewares.use('/api/cctv', async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      // Refuse cross-site requests before any catalog or upstream work. The
      // keyless gate keeps the routes reachable behind a reverse proxy; the
      // key-bearing Street View fallback below has its own check.
      if (admitSameSiteKeyless(req, res)) return;
      const sources = await getCctvSources();
      const sourceById = new Map(sources.map((source) => [source.id, source]));

      if (url.pathname === '/sources') {
        const quebecVideo = quebecBrowserVideoEnabled();
        const body = {
          trimmedPacks: getCctvSources.trimmedPacks?.(sources) ?? [],
          sources: sources.map((source) => ({
            id: source.id,
            pack: source.pack,
            name: source.name,
            city: source.city,
            cityId: source.cityId,
            provider: source.provider,
            lat: source.lat,
            lon: source.lon,
            frameRefreshMs: source.frameRefreshMs,
            headingDeg: source.headingDeg,
            headingConfidence: source.headingConfidence || '',
            pitchDeg: source.pitchDeg,
            fovDeg: source.fovDeg,
            rangeM: source.rangeM,
            mountHeightM: source.mountHeightM,
            groundElevationM: source.groundElevationM,
            feedType: normalizeFeedType(source.feedType),
            sourceKind:
              source.sourceKind || (source.url ? 'configured' : 'fallback'),
            sourceUrl: source.sourceUrl || '',
            browserMediaUrl:
              quebecVideo && source.sourceKind === 'quebec-511-browser'
                ? quebec511VideoUrl(source.id)
                : '',
            accuracyM: source.accuracyM,
            positionSource: source.positionSource || '',
            poseSource: source.poseSource,
            model: source.model || '',
            manufacturer: source.manufacturer || '',
            license: source.license,
            credit: source.credit || '',
            code: source.code || '',
            groundHeights: source.groundHeights || null,
          })),
        };
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(body));
        return;
      }

      if (url.pathname === '/health') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ cameras: health.list() }));
        return;
      }

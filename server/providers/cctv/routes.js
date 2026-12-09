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

      if (url.pathname.startsWith('/stream/')) {
        const cameraId =
          decodeURIComponent(url.pathname.replace('/stream/', '').trim()) ||
          'camera';
        const source = sourceById.get(cameraId);
        const payload = buildStreamPayload(source, cameraId);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(payload));
        return;
      }

      if (url.pathname.startsWith('/media/')) {
        const parsed = parseMediaPath(url.pathname);
        if (!parsed) {
          res.writeHead(404);
          res.end();
          return;
        }
        const { cameraId, segmentPath, segmentIndex } = parsed;
        const source = sourceById.get(cameraId);
        const mediaUrl = source?.url || '';
        const feedType = normalizeFeedType(source?.feedType || 'image');
        // Live feeds only. A still camera is served by /frame, whose fetch
        // keeps redirects on the registered origin, accepts only raster
        // images and caps the body; relaying it here would bypass all three.
        if (!isVideoFeedType(feedType) && feedType !== 'mjpeg') {
          res.writeHead(404, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          });
          res.end(
            JSON.stringify({
              error: 'No live media for this camera; use the frame endpoint',
            }),
          );
          return;
        }
        const leaseId = url.searchParams.get('lease');
        if (feedType === 'hls' && !/^[a-f0-9-]{36}$/i.test(leaseId || '')) {
          res.writeHead(400);
          res.end();
          return;
        }
        if (req.method === 'DELETE') {
          if (leaseId) puller.release(cameraId, leaseId);
          res.writeHead(204);
          res.end();
          return;
        }
        if (req.method !== 'GET') {
          res.writeHead(405);
          res.end();
          return;
        }
        if (feedType === 'hls') {
          if (
            !/^https?:\/\//i.test(mediaUrl) ||
            !/\.m3u8(?:\?|$)/i.test(mediaUrl)
          ) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error:
                  'This stream requires an unsupported transport; use the frame fallback',
              }),
            );
            return;
          }
          if (segmentPath) {
            const body = puller.getSegment(
              cameraId,
              url.searchParams.get('session'),
              Number(segmentIndex),
              leaseId,
            );
            res.writeHead(body ? 200 : 404, {
              'Content-Type': 'video/mp2t',
              'Cache-Control': 'no-store',
            });
            res.end(body || undefined);
            return;
          }
          const downstream = watchDownstreamClose(res);
          let entry;
          const cancelPending = () => {
            if (entry) puller.release(cameraId, leaseId);
          };
          try {
            entry = await puller.ensure(cameraId, mediaUrl, leaseId);
            if (downstream.closed) {
              cancelPending();
              return;
            }
            downstream.signal.addEventListener('abort', cancelPending, {
              once: true,
            });
            if (!(await puller.waitReady(entry, downstream.signal)))
              throw new Error('Stream unavailable');
            const playlist = await puller.buildPlaylist(
              entry,
              cameraId,
              leaseId,
            );
            if (downstream.closed) return;
            if (!playlist) throw new Error('Stream unavailable');
            health.set(cameraId, {
              status: 'ok',
              sourceKind: 'live',
              label: source?.provider || 'Configured source',
              message: 'Live HLS connected',
            });
            res.writeHead(200, {
              'Content-Type': 'application/vnd.apple.mpegurl',
              'Cache-Control': 'no-store',
              'X-CCTV-Source': 'hls-pull',
              'X-CCTV-Session': entry.token,
            });
            res.end(playlist);
          } catch {
            health.set(cameraId, {
              status: 'degraded',
              sourceKind: 'fallback',
              label: source?.provider || 'Configured source',
              message: 'Live HLS unavailable',
            });
            if (!downstream.closed) {
              res.writeHead(503, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                'Retry-After': '2',
              });
              res.end(JSON.stringify({ error: 'Live stream unavailable' }));
            }
          } finally {
            downstream.signal.removeEventListener('abort', cancelPending);
          }
          return;
        }
        if (segmentPath || req.method !== 'GET') {
          res.writeHead(404);
          res.end();
          return;
        }

        if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
          health.set(cameraId, {
            status: 'degraded',
            sourceKind: 'fallback',
            label: source?.provider || 'No upstream URL',
            message: 'No stream URL configured',
          });
          res.writeHead(404, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          });
          res.end(
            JSON.stringify({
              error: 'No media URL configured for this camera',
            }),
          );
          return;
        }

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

        // Bound before the request goes out: most of the wait is before any
        // header arrives, and a viewer who leaves during it must take the
        // upstream request with them.
        const downstream = watchDownstreamClose(res);
        try {
          const upstreamHeaders = {
            'User-Agent': 'sextant-cctv-proxy/1.0',
          };
          // Never forward the client's own string: a Range this proxy does
          // not accept is dropped and the request proceeds without one.
          const requestRange = sanitizeCctvRangeHeader(req.headers?.range);
          if (requestRange) upstreamHeaders.Range = requestRange;
          const upstream = await fetchCctvMediaUpstream(mediaUrl, {
            headers: upstreamHeaders,
            signal: downstream.signal,
          });
          if (downstream.closed) {
            // The headers arrived for a viewer who is no longer there.
            try {
              await upstream.body?.cancel();
            } catch {
              /* already closed */
            }
            return;
          }
          if (!upstream.ok) {
            try {
              await upstream.body?.cancel();
            } catch {
              /* already closed */
            }
            health.set(cameraId, {
              status: 'degraded',
              sourceKind: 'upstream',
              label: source?.provider || 'Configured source',
              message: `Upstream HTTP ${upstream.status}`,
            });
            res.writeHead(upstream.status, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            });
            res.end(
              JSON.stringify({
                error: `Upstream returned ${upstream.status}`,
              }),
            );
            return;
          }

          // The relayed type is the feed kind's own, checked before the
          // camera counts as healthy and before any byte is relayed.
          const contentType = cctvLiveMediaType(
            feedType,
            upstream.headers.get('content-type'),
          );
          if (!contentType) {
            try {
              await upstream.body?.cancel();
            } catch {
              /* already closed */
            }
            health.set(cameraId, {
              status: 'degraded',
              sourceKind: 'upstream',
              label: source?.provider || 'Configured source',
              message: 'Unexpected media type',
            });
            res.writeHead(502, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify({ error: 'Media proxy failed' }));
            return;
          }
          health.set(cameraId, {
            status: 'ok',
            sourceKind: isVideoFeedType(feedType) ? 'live' : 'snapshot',
            label: source?.provider || 'Configured source',
            message: isVideoFeedType(feedType)
              ? 'Live stream connected'
              : 'Snapshot feed connected',
          });

          await proxyMediaResponse(res, upstream, {
            contentType,
            sourceHeader: isVideoFeedType(feedType)
              ? 'live-media'
              : 'upstream-image',
          });
          return;
        } catch (error) {
          if (downstream.closed) {
            // The viewer left mid-request. That is not a camera fault and
            // there is nobody to answer.
            return;
          }
          const timedOut =
            error?.name === 'AbortError' || error?.name === 'TimeoutError';
          // GET /api/cctv/health serializes `message`, and the CCTV panel
          // renders it as a status label, so the raw error would leave the
          // server by a different door than the sanitized body below and
          // land on screen.
          //
          // The log line drops the text too, unlike the catch at the bottom
          // of this file: a media-fetch failure names the camera's upstream
          // host, and these lines get pasted into issues. The status codes
          // below carry the diagnosis — 504 for a timeout, 502 otherwise.
          console.warn('[CCTV Proxy] media fetch failed');
          health.set(cameraId, {
            status: 'degraded',
            sourceKind: 'upstream',
            label: source?.provider || 'Configured source',
            message: 'Media fetch failed',
          });
          res.writeHead(timedOut ? 504 : 502, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          });
          res.end(
            JSON.stringify({
              error: timedOut
                ? 'Upstream media timeout'
                : 'Media proxy failed',
            }),
          );
          return;
        }
      }

      if (!url.pathname.startsWith('/frame/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }

      const cameraId =
        decodeURIComponent(url.pathname.replace('/frame/', '').trim()) ||
        'camera';
      const source = sourceById.get(cameraId);
      const { label, city, lat, lon, heading, fov, pitch } = frameQuery(
        url,
        source,
        cameraId,
      );

      // Only use server-registered upstream URLs — never accept client-supplied URLs
      // (prevents SSRF via ?upstream= query parameter)
      const upstreamCandidate =
        source?.snapshotUrl ||
        (!isVideoFeedType(normalizeFeedType(source?.feedType))
          ? source?.url
          : '');

      const upstreamImage =
        source?.pack === 'world-cameras'
          ? await frameCache.fetchThrottled(
              source,
              cameraId,
              upstreamCandidate,
            )
          : source?.sourceKind === 'ottawa-traffic'
            ? await frameCache.fetchThrottled(
                source,
                cameraId,
                ottawaAuthorizedFrameUrl(upstreamCandidate),
              )
            : source?.sourceKind === 'txdot-its'
              ? await fetchTxdotSnapshot(upstreamCandidate)
              : await fetchCctvImageFromUpstream(upstreamCandidate, {
                  allowMjpeg: source?.sourceKind === 'taiwan-highway-motc',
                });
      if (
        source?.sourceKind === 'mlit-river' &&
        isMlitRiverAdjustmentImage(upstreamImage)
      ) {
        const svg = buildSyntheticCctvSvg({
          cameraId,
          label,
          city,
          status: 'CAMERA UNDER ADJUSTMENT',
        });
        health.set(cameraId, {
          status: 'degraded',
          sourceKind: 'snapshot',
          label: source.provider || 'MLIT river cameras',
          message: 'Provider camera under adjustment',
        });
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml',
          'Cache-Control': 'no-store',
          'X-CCTV-Source': 'provider-maintenance',
        });
        res.end(svg);
        return;
      }
      if (upstreamImage?.throttled) {
        // Inside the provider's refresh floor with no frame to reuse: a
        // placeholder, not Street View, and no health change.
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml',
          'Cache-Control': 'no-store',
          'X-CCTV-Source': 'synthetic',
        });
        res.end(
          buildSyntheticCctvSvg({
            cameraId,
            label,
            city,
            status: 'WAITING FOR NEXT FRAME',
          }),
        );
        return;
      }
      if (upstreamImage?.ok) {
        health.set(cameraId, {
          status: upstreamImage.stale ? 'degraded' : 'ok',
          sourceKind: 'snapshot',
          label: source?.provider || 'Configured source',
          message: upstreamImage.stale
            ? 'Serving last snapshot; refresh failed'
            : upstreamImage.cached
              ? 'Cached snapshot active'
              : 'Upstream snapshot active',
        });
        res.writeHead(200, {
          'Content-Type': upstreamImage.contentType,
          'Cache-Control': 'no-store',
          'X-CCTV-Source': 'upstream-image',
        });
        res.end(upstreamImage.body);
        return;
      }

      // The Street View fallback spends the Google key, so a forwarded
      // request (whose client this server cannot see) gets the placeholder,
      // as if no key were configured. Any forwarding header counts, even an
      // empty one.
      const forwarded = PROXY_SIGNALS.some(
        (name) => req.headers?.[name] !== undefined,
      );
      const sv = forwarded
        ? null
        : await streetViewFallback({
            lat,
            lon,
            heading,
            fov,
            pitch,
          });
      if (sv?.ok) {
        health.set(cameraId, {
          status: 'degraded',
          sourceKind: 'streetview',
          label: 'Google Street View',
          message: 'Fallback Street View frame',
        });
        res.writeHead(200, {
          'Content-Type': sv.contentType,
          'Cache-Control': 'no-store',
          'X-CCTV-Source': 'streetview',
        });
        res.end(sv.body);
        return;
      }

      const svg = buildSyntheticCctvSvg({
        cameraId,
        label,
        city,
        status: fallbackStatus(source),
      });

      health.set(cameraId, {
        status: 'degraded',
        sourceKind: 'synthetic',
        label: source?.provider || 'Synthetic fallback',
        message: source?.url
          ? 'Upstream unavailable'
          : 'No source configured',
      });

      res.writeHead(200, {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'no-store',
        'X-CCTV-Source': 'synthetic',
      });
      res.end(svg);
    } catch (error) {
      console.error('[CCTV Proxy]', error?.message || String(error));
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'CCTV proxy error' }));
    }
  });
}

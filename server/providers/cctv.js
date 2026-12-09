/**
 * Façade du proxy CCTV. Elle assemble les couches et ne décide rien :
 * le catalogue vient de `cctv/catalog.js`, la santé de `cctv/health.js`, le
 * cache de `cctv/frame-cache.js` et les routes de `cctv/routes.js`.
 */
import { createCctvCatalog } from './cctv/catalog.js';
import { fetchCctvImageFromUpstream } from './cctv/media.js';
import {
  CCTV_FRAME_FETCH_TIMEOUT_MS,
  CCTV_MAX_SOURCES_CEILING,
} from './cctv/constants.js';
import { createHlsPuller } from './cctv/stream.js';
import { createCctvHealth } from './cctv/health.js';
import { createFrameCache } from './cctv/frame-cache.js';
import { installCctvRoutes } from './cctv/routes.js';

export { CCTV_FRAME_FETCH_TIMEOUT_MS, fetchCctvImageFromUpstream };

/**
 * Vite plugin: CCTV camera proxy with source registry, frame/media serving,
 * fallback chain (upstream -> Street View -> synthetic SVG), and health tracking.
 *
 * Endpoints:
 *   GET /api/cctv/sources        — list all registered camera sources
 *   GET /api/cctv/health         — per-camera health/status report
 *   GET /api/cctv/stream/:id     — stream info (feedType, URLs) for a camera
 *   GET /api/cctv/media/:id      — proxy live video media from upstream
 *   GET /api/cctv/frame/:id      — single frame with fallback chain
 *
 * @returns {import('vite').Plugin}
 */
export function cctvProxy({ sourceRoot = process.cwd() } = {}) {
  const getCctvSources = createCctvCatalog({ sourceRoot });
  /** Cap on health map entries to prevent unbounded growth. Sized to the
   * CCTV_MAX_SOURCES ceiling so health/status observability is never evicted
   * for any catalog the proxy can actually serve. */
  const health = createCctvHealth({ maxEntries: CCTV_MAX_SOURCES_CEILING });
  /** Live HLS strategies (see ./cctv/stream.js). Shared across dev and preview. */
  const puller = createHlsPuller();
  /**
   * Bounded transient image reuse keeps cadence-limited providers (World
   * stills, Ottawa's once-a-minute API) inside their refresh floor. The byte
   * cap is the real bound; the entry cap only limits map overhead.
   */
  const frameCache = createFrameCache({
    maxEntries: 1024,
    maxEntryBytes: 2 * 1024 * 1024,
    maxBytes: 32 * 1024 * 1024,
    fetchFrame: fetchCctvImageFromUpstream,
  });

  const installMiddleware = (server) => {
    installCctvRoutes(server, {
      getCctvSources,
      health,
      frameCache,
      puller,
    });
  };
  return {
    name: 'cctv-proxy',
    configureServer: installMiddleware,
    configurePreviewServer: installMiddleware,
  };
}

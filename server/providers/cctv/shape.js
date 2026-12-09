/**
 * Couche 2 — calcul pur. Formes de requête et de réponse du proxy CCTV.
 *
 * Aucune entrée/sortie : une `URL` entre, un objet plat sort. Les constantes de
 * transport vivent ailleurs.
 */
import { normalizeFeedType, isVideoFeedType } from './normalize.js';

/** Build a JSON payload describing stream info (feedType, URLs) for a camera. */
export function buildStreamPayload(source, cameraId) {
  const feedType = normalizeFeedType(source?.feedType || 'image');
  return {
    id: cameraId,
    feedType,
    mediaUrl: isVideoFeedType(feedType)
      ? `/api/cctv/media/${encodeURIComponent(cameraId)}`
      : null,
    frameUrl: `/api/cctv/frame/${encodeURIComponent(cameraId)}`,
    provider: source?.provider || '',
    sourceKind:
      source?.sourceKind || (source?.url ? 'configured' : 'fallback'),
  };
}

/** Les paramètres d'une image de secours, lus d'abord dans l'URL puis dans la source. */
export function frameQuery(url, source, cameraId) {
  const label = url.searchParams.get('label') || source?.name || cameraId;
  const city = url.searchParams.get('city') || source?.city || '';
  const lat = Number(url.searchParams.get('lat') || source?.lat);
  const lon = Number(url.searchParams.get('lon') || source?.lon);
  const heading = Number(
    url.searchParams.get('heading') || source?.headingDeg,
  );
  const fov = Number(url.searchParams.get('fov') || source?.fovDeg);
  const pitch = Number(url.searchParams.get('pitch') || source?.pitchDeg);
  return { label, city, lat, lon, heading, fov, pitch };
}

/** Un chemin `/media/:id` ou `/media/:id/seg_N.ts`, ou `null`. */
export function parseMediaPath(pathname) {
  const match = /^\/media\/([^/]+)(?:\/(seg_(\d+)\.ts))?$/.exec(pathname);
  if (!match) return null;
  return {
    cameraId: decodeURIComponent(match[1]),
    segmentPath: match[2] || null,
    segmentIndex: match[3],
  };
}

/** Le statut affiché sur l'image synthétique quand aucun amont ne répond. */
export function fallbackStatus(source) {
  return source?.url ? 'UPSTREAM UNAVAILABLE' : 'NO UPSTREAM CONFIGURED';
}

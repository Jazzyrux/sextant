/**
 * Couche 1 — transport. Image statique Google Street View, appelée côté serveur.
 *
 * Le repli dépense la clé Google : ce module ne fait que la requête et le
 * contrôle du type raster. La politique d'accès reste dans la route.
 */
import { CCTV_FRAME_FETCH_TIMEOUT_MS } from './constants.js';
import { cctvRasterImageType } from './media.js';
import { googleServerApiKey } from '../places/google-key.js';

/**
 * Fetch a Google Street View static image as a fallback frame. Server-side
 * call, never reaches the browser — prefers GOOGLE_MAPS_SERVER_API_KEY
 * (#33: a key scoped to Street View Static/Places, restricted by server IP
 * rather than HTTP referrer) and falls back to the browser-exposed
 * GOOGLE_MAPS_API_KEY for setups that haven't split the two yet.
 */
export async function streetViewFallback({ lat, lon, heading, fov, pitch }) {
  const streetViewKey = googleServerApiKey();
  if (!streetViewKey || !Number.isFinite(lat) || !Number.isFinite(lon))
    return null;
  try {
    const sv = new URL('https://maps.googleapis.com/maps/api/streetview');
    sv.searchParams.set('size', '960x540');
    sv.searchParams.set('location', `${lat},${lon}`);
    sv.searchParams.set(
      'heading',
      String(Number.isFinite(heading) ? heading : 0),
    );
    sv.searchParams.set(
      'fov',
      String(Number.isFinite(fov) ? Math.max(20, Math.min(120, fov)) : 80),
    );
    sv.searchParams.set(
      'pitch',
      String(Number.isFinite(pitch) ? Math.max(-40, Math.min(20, pitch)) : 0),
    );
    sv.searchParams.set('source', 'outdoor');
    sv.searchParams.set('return_error_code', 'true');
    sv.searchParams.set('key', streetViewKey);

    const svResp = await fetch(sv.toString(), {
      headers: { 'User-Agent': 'sextant-cctv-proxy/1.0' },
      signal: AbortSignal.timeout(CCTV_FRAME_FETCH_TIMEOUT_MS),
    });
    const svType = cctvRasterImageType(svResp.headers.get('content-type'));
    if (!svResp.ok || !svType) {
      try {
        await svResp.body?.cancel();
      } catch {
        /* no-op */
      }
      return null;
    }

    return {
      ok: true,
      body: Buffer.from(await svResp.arrayBuffer()),
      contentType: svType,
    };
  } catch {
    return null;
  }
}

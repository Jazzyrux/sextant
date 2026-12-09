/**
 * Couche 1 — transport. Deux lectures amont bornées : XML et PNG.
 *
 * Aucune décision produit ici : le type attendu et la taille viennent de
 * l'appelant, et une réponse non conforme lève une erreur de transport.
 */
import { readResponseTextCapped } from '../common/http.js';
import { readWindBody as readBytesCapped } from '../../../src/sources/windBody.js';
import { failure, validatePng } from './units.js';

export function createUpstream({ fetchImpl }) {
  async function upstream(url, signal, image = null) {
    signal.throwIfAborted();
    const response = await fetchImpl(url, {
      signal,
      redirect: 'error',
      headers: { Accept: image ? 'image/png' : 'application/xml,text/xml' },
    });
    if (
      !response.ok ||
      (image &&
        !/^image\/png(?:;|$)/i.test(response.headers.get('content-type') || ''))
    ) {
      await response.body?.cancel();
      throw failure('weather_upstream_unavailable');
    }
    const value = image
      ? validatePng(
          await readBytesCapped(response, image.maxBytes, signal),
          image.width,
          image.height,
        )
      : await readResponseTextCapped(response, 512 * 1024, signal);
    signal.throwIfAborted();
    return value;
  }

  return { upstream };
}

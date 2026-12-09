/* Couche 1 — appels HTTP aux services voisins. Aucune décision métier. */

import { SEXTANT_URL, STARNET_URL } from '../config.mjs';

async function askStarNetOnce(pathname, options = {}) {
  const response = await fetch(`${STARNET_URL}${pathname}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      // These are local server-to-server calls, not browser requests. Sending
      // an Origin makes StarNet's same-site gate compare it with the Host the
      // reverse proxy actually delivers, which is not the URL we dialed.
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 90_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      payload.error || `STARNET a répondu HTTP ${response.status}`,
    );
  return payload;
}

export async function askStarNet(pathname, options = {}) {
  let lastError;
  // A kept-alive StarNet socket is sometimes reset between two layer reads;
  // one short retry keeps a transient reset from looking like an outage.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await askStarNetOnce(pathname, options);
    } catch (error) {
      lastError = error;
      if (
        attempt === 0 &&
        /fetch failed|socket hang up|ECONNRESET|other side closed/i.test(
          String(error?.message || error),
        )
      ) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export async function askSextant(pathname, options = {}) {
  const response = await fetch(`${SEXTANT_URL}${pathname}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 90_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      payload.error || `Sextant a répondu HTTP ${response.status}`,
    );
  return payload;
}

/**
 * Layer 1 — the HTTPS transport.
 *
 * A redirect-following GET with a timeout. It returns the response; it does not
 * decide whether the status is good.
 */
import { fetchHttps } from '../../services/starnet/agents/bulkDirectories.js';

export function requestArchive(url, { headers, timeoutMs, range } = {}) {
  return fetchHttps(url, {
    redirect: 'follow',
    headers: {
      ...(range ? { Range: range } : {}),
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

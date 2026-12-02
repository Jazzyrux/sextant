import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Agent 2 follows URLs that came out of third-party registry and map records,
 * so every hop is untrusted. This module is the only place the agents fetch an
 * arbitrary address: it accepts http/https, resolves the host, and refuses
 * anything that lands on a private, loopback, link-local or otherwise special
 * range — the shape a registry record would need to reach this machine's own
 * services or its LAN.
 */

const BLOCKED_V4 = [
  [/^0\./, 'this-network'],
  [/^10\./, 'private'],
  [/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, 'carrier-grade NAT'],
  [/^127\./, 'loopback'],
  [/^169\.254\./, 'link-local'],
  [/^172\.(1[6-9]|2\d|3[01])\./, 'private'],
  [/^192\.0\.0\./, 'IETF protocol assignment'],
  [/^192\.168\./, 'private'],
  [/^198\.1[89]\./, 'benchmarking'],
  [/^22[4-9]\.|^23\d\./, 'multicast'],
  [/^2[4-5]\d\./, 'reserved'],
];

function blockedV4(address) {
  return BLOCKED_V4.find(([pattern]) => pattern.test(address))?.[1] || null;
}

function blockedV6(address) {
  const normalized = address.toLowerCase();
  if (normalized === '::' || normalized === '::1') return 'loopback';
  if (normalized.startsWith('fe80')) return 'link-local';
  if (normalized.startsWith('fc') || normalized.startsWith('fd'))
    return 'unique local';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  if (mapped) return blockedV4(mapped[1]);
  return null;
}

export function isBlockedAddress(address) {
  const family = isIP(address);
  if (family === 4) return blockedV4(address);
  if (family === 6) return blockedV6(address);
  return 'not an address';
}

/**
 * Validate a URL and resolve it. Returns the parsed URL plus the resolved
 * address, or throws with a `code` the API can report.
 * @param {string} input
 * @param {{allowHosts?: string[]}} [options]
 */
export async function assertPublicUrl(input, { allowHosts = [] } = {}) {
  let url;
  try {
    url = new URL(String(input || ''));
  } catch {
    throw Object.assign(new Error('Invalid URL'), { code: 'BAD_URL' });
  }
  if (!['http:', 'https:'].includes(url.protocol))
    throw Object.assign(new Error('Only http and https are fetched'), {
      code: 'BAD_SCHEME',
    });
  if (url.username || url.password)
    throw Object.assign(new Error('URLs with credentials are refused'), {
      code: 'BAD_URL',
    });
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (
    allowHosts.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    )
  )
    return { url, address: null, host };
  if (isIP(host)) {
    const blocked = isBlockedAddress(host);
    if (blocked)
      throw Object.assign(new Error(`Refused ${host}: ${blocked}`), {
        code: 'PRIVATE_ADDRESS',
      });
    return { url, address: host, host };
  }
  let addresses;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw Object.assign(new Error(`Cannot resolve ${host}`), {
      code: 'DNS_FAILED',
    });
  }
  if (!addresses.length)
    throw Object.assign(new Error(`Cannot resolve ${host}`), {
      code: 'DNS_FAILED',
    });
  for (const entry of addresses) {
    const blocked = isBlockedAddress(entry.address);
    if (blocked)
      throw Object.assign(
        new Error(`Refused ${host} (${entry.address}): ${blocked}`),
        { code: 'PRIVATE_ADDRESS' },
      );
  }
  return { url, address: addresses[0].address, host };
}

/**
 * Fetch a public URL as text with hard caps. Redirects are followed manually
 * so every hop is re-validated, which `redirect: 'follow'` would skip.
 * @param {string} input
 * @param {{maxBytes?: number, timeoutMs?: number, headers?: Record<string,string>}} [options]
 */
export async function fetchPublicText(
  input,
  {
    maxBytes = 512 * 1024,
    timeoutMs = 9000,
    headers = {},
    fetchImpl = fetch,
  } = {},
) {
  let current = input;
  for (let hop = 0; hop < 4; hop++) {
    const { url } = await assertPublicUrl(current);
    const response = await fetchImpl(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent':
          'GodsEyeView-BusinessIntel/1.0 (+https://github.com/bilawalsidhu/gods-eye-view)',
        Accept:
          'text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.5',
        'Accept-Language': 'fr,en;q=0.8',
        ...headers,
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location)
        throw Object.assign(new Error('Redirect without a location'), {
          code: 'BAD_REDIRECT',
        });
      current = new URL(location, url).toString();
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`HTTP ${response.status}`), {
        code: 'HTTP_ERROR',
        status: response.status,
      });
    }
    const type = response.headers.get('content-type') || '';
    if (!/text\/|json|xml|javascript/.test(type) && type) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`Unsupported content type ${type}`), {
        code: 'BAD_CONTENT_TYPE',
      });
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return {
      url: url.toString(),
      status: response.status,
      contentType: type,
      text: buffer.subarray(0, maxBytes).toString('utf8'),
      truncated: buffer.length > maxBytes,
    };
  }
  throw Object.assign(new Error('Too many redirects'), {
    code: 'BAD_REDIRECT',
  });
}

import { createHmac, randomBytes } from 'node:crypto';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;

/** RFC 3986 encoding used by OAuth 1.0a signatures and headers. */
function encode(value) {
  return encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * NetSuite account IDs have two forms: the host is lowercase and hyphenated,
 * while the OAuth realm is uppercase and underscore-separated (`123_SB1`).
 */
export function netsuiteAccount(accountId) {
  const raw = String(accountId || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(raw)) return null;
  const hostPart = raw.replace(/_/g, '-').toLowerCase();
  return {
    realm: raw.replace(/-/g, '_'),
    host: `${hostPart}.suitetalk.api.netsuite.com`,
  };
}

function baseUrl(env) {
  const account = netsuiteAccount(env.NETSUITE_ACCOUNT_ID);
  if (!account) return null;
  const override = String(env.NETSUITE_BASE_URL || '').trim();
  if (override) {
    try {
      const url = new URL(override);
      if (url.protocol !== 'https:' || url.username || url.password)
        return null;
      return { account, url };
    } catch {
      return null;
    }
  }
  return {
    account,
    url: new URL(
      `https://${account.host}/services/rest/record/v1/customer?limit=1`,
    ),
  };
}

/** Normalize the URL for the OAuth 1.0a signature base string. */
function signatureUrl(url) {
  return `${url.protocol}//${url.host}${url.pathname}`;
}

/**
 * Sign a NetSuite TBA request. The realm is sent in the header but, per the
 * NetSuite/OAuth 1.0a rules, is deliberately not included in the base string.
 */
export function signNetSuiteRequest({
  method = 'GET',
  url,
  consumerKey,
  consumerSecret,
  tokenId,
  tokenSecret,
  realm,
  nonce = randomBytes(16).toString('hex'),
  timestamp = Math.floor(Date.now() / 1000),
}) {
  const target = url instanceof URL ? url : new URL(String(url));
  const oauth = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA256',
    oauth_timestamp: String(timestamp),
    oauth_token: tokenId,
    oauth_version: '1.0',
  };
  const parameters = [
    ...target.searchParams.entries(),
    ...Object.entries(oauth),
  ]
    .map(([key, value]) => [encode(key), encode(value)])
    .sort(([aKey, aValue], [bKey, bValue]) =>
      aKey === bKey ? aValue.localeCompare(bValue) : aKey.localeCompare(bKey),
    )
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  const baseString = [
    method.toUpperCase(),
    encode(signatureUrl(target)),
    encode(parameters),
  ].join('&');
  const signingKey = `${encode(consumerSecret)}&${encode(tokenSecret)}`;
  const signature = createHmac('sha256', signingKey)
    .update(baseString)
    .digest('base64');
  const header = [
    `realm="${encode(realm)}"`,
    ...Object.entries(oauth).map(([key, value]) => `${key}="${encode(value)}"`),
    `oauth_signature="${encode(signature)}"`,
  ].join(', ');
  return { Authorization: `OAuth ${header}` };
}

/** GET one customer: a read-only connectivity and TBA permission check. */
export async function probeNetSuite(
  env = process.env,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = () => new Date(),
  } = {},
) {
  const started = Date.now();
  const required = [
    'NETSUITE_ACCOUNT_ID',
    'NETSUITE_CONSUMER_KEY',
    'NETSUITE_CONSUMER_SECRET',
    'NETSUITE_TOKEN_ID',
    'NETSUITE_TOKEN_SECRET',
  ];
  const missing = required.filter((name) => !env[name]);
  if (missing.length)
    return probeFailed(
      started,
      `Configuration NetSuite manquante: ${missing.join(', ')}.`,
    );

  const target = baseUrl(env);
  if (!target)
    return probeFailed(started, 'Compte NetSuite absent ou invalide.');

  try {
    const signed = signNetSuiteRequest({
      url: target.url,
      consumerKey: env.NETSUITE_CONSUMER_KEY,
      consumerSecret: env.NETSUITE_CONSUMER_SECRET,
      tokenId: env.NETSUITE_TOKEN_ID,
      tokenSecret: env.NETSUITE_TOKEN_SECRET,
      realm: target.account.realm,
      timestamp: Math.floor(now().getTime() / 1000),
    });
    const response = await fetchImpl(target.url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...signed,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok
      ? probeOk(started, 'NetSuite répond')
      : probeFailed(started, `NetSuite : HTTP ${response.status}`);
  } catch (error) {
    return probeFailed(started, safeErrorDetail(error));
  }
}

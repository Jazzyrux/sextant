import { createHash, createHmac } from 'node:crypto';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;
/** SHA-256 of an empty body: the payload hash of every bodyless S3 request. */
export const EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();

/**
 * RFC 3986 encoding for SigV4. URLSearchParams uses `+` for spaces, while AWS
 * requires `%20`.
 */
function encode(value) {
  return encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalPath(pathname) {
  const path = pathname || '/';
  return path
    .split('/')
    .map((part) => encode(decodeURIComponent(part)))
    .join('/');
}

function canonicalQuery(searchParams) {
  return [...searchParams.entries()]
    .map(([key, value]) => [encode(key), encode(value)])
    .sort(([aKey, aValue], [bKey, bValue]) =>
      aKey === bKey ? aValue.localeCompare(bValue) : aKey.localeCompare(bKey),
    )
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

export function s3Url(env) {
  const bucket = String(env.S3_BUCKET || '').trim();
  const region = String(env.S3_REGION || env.AWS_REGION || '').trim();
  if (!bucket || !region) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,62}$/.test(bucket)) return null;

  const endpoint = String(env.S3_ENDPOINT || '').trim();
  if (endpoint) {
    let base;
    try {
      base = new URL(endpoint);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(base.protocol)) return null;
    if (base.username || base.password || base.search || base.hash) return null;
    if (
      base.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '::1', '[::1]'].includes(
        base.hostname.toLowerCase(),
      )
    )
      return null;
    const prefix = base.pathname.replace(/\/+$/, '');
    base.pathname = `${prefix}/${encode(bucket)}`;
    return base;
  }

  // A bucket containing dots cannot safely use virtual-host TLS because of
  // wildcard certificate matching; use the path-style AWS endpoint instead.
  if (bucket.includes('.')) {
    return new URL(`https://s3.${region}.amazonaws.com/${encode(bucket)}`);
  }
  return new URL(`https://${bucket}.s3.${region}.amazonaws.com/`);
}

/**
 * Backblaze B2, mapped onto the generic S3 names.
 *
 * B2 speaks S3 and publishes one endpoint per region, so the only provider
 * specific part is the endpoint and the legacy key names it still accepts.
 * A half-configured or invalid block returns `null` rather than an endpoint
 * guessed from a malformed region: an upload to the wrong host is worse than
 * an archive that stays local.
 */
export function b2Env(env = process.env) {
  const accessKeyId = String(
    env.B2_APPLICATION_KEY_ID || env.B2_KEY_ID || '',
  ).trim();
  const secretAccessKey = String(
    env.B2_APPLICATION_KEY || env.B2_APP_KEY || '',
  ).trim();
  const bucket = String(env.B2_BUCKET || '').trim();
  const region = String(env.B2_REGION || '').trim();
  if (!accessKeyId || !secretAccessKey || !bucket || !region) return null;
  // B2 regions read `us-west-004`, `eu-central-003`; anything else (a typo, a
  // provider name such as `auto`, an upper-cased copy) has no endpoint.
  if (!/^[a-z]{2}-[a-z]+-\d{3}$/.test(region)) return null;
  // B2 bucket names: 6–50 characters, lower-case letters, digits and hyphens,
  // starting and ending on a letter or digit.
  if (!/^[a-z0-9][a-z0-9-]{4,48}[a-z0-9]$/.test(bucket)) return null;
  const endpoint =
    String(env.B2_ENDPOINT || '').trim() ||
    `https://s3.${region}.backblazeb2.com`;
  return {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_REGION: region,
    S3_BUCKET: bucket,
    S3_ENDPOINT: endpoint,
  };
}

/**
 * Cloudflare R2, mapped onto the generic S3 names.
 *
 * Two spellings live in the wild: the short `R2_*` block and the prefixed
 * `CLOUDFLARE_R2_*` one. R2 signs with the `auto` region and one endpoint per
 * account, so the account id must be the real 32-hex one.
 */
export function r2Env(env = process.env) {
  const accountId = String(
    env.R2_ACCOUNT_ID || env.CLOUDFLARE_R2_ACCOUNT_ID || '',
  ).trim();
  const accessKeyId = String(
    env.R2_ACCESS_KEY_ID || env.CLOUDFLARE_R2_ACCESS_KEY_ID || '',
  ).trim();
  const secretAccessKey = String(
    env.R2_SECRET_ACCESS_KEY || env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '',
  ).trim();
  const bucket = String(env.R2_BUCKET || env.R2_BUCKET_NAME || '').trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  if (!/^[0-9a-f]{32}$/i.test(accountId)) return null;
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  return {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_REGION: 'auto',
    S3_BUCKET: bucket,
    S3_ENDPOINT: `https://${accountId}.r2.cloudflarestorage.com`,
  };
}

/**
 * Build the headers for one signed S3 request. Exported for signature tests;
 * callers must not persist the returned Authorization header.
 */
export function signS3Request({
  method = 'HEAD',
  url,
  region,
  accessKeyId,
  secretAccessKey,
  sessionToken = '',
  extraHeaders = {},
  payloadHash = EMPTY_SHA256,
  date = new Date(),
}) {
  const target = url instanceof URL ? url : new URL(String(url));
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const headers = {
    host: target.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...Object.fromEntries(
      Object.entries(extraHeaders)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([name, value]) => [name.toLowerCase(), String(value)]),
    ),
  };
  if (sessionToken) headers['x-amz-security-token'] = sessionToken;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names
    .map((name) => `${name}:${String(headers[name]).trim()}\n`)
    .join('');
  const signedHeaders = names.join(';');
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalPath(target.pathname),
    canonicalQuery(target.searchParams),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256(canonicalRequest),
  ].join('\n');
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), 's3'),
    'aws4_request',
  );
  const signature = createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/**
 * Time-limited read URL for one object: SigV4 moved into the query string.
 *
 * The payload is `UNSIGNED-PAYLOAD` because a presigned URL carries no body
 * hash to check, and the signature covers the host header alone. The result
 * is a `URL`; callers must not log it, since the query carries the credential.
 */
export function presignS3Url({
  url,
  region,
  accessKeyId,
  secretAccessKey,
  sessionToken = '',
  expiresIn = 3600,
  method = 'GET',
  date = new Date(),
}) {
  const target = url instanceof URL ? new URL(url.href) : new URL(String(url));
  const seconds = Math.min(
    Math.max(Math.trunc(Number(expiresIn) || 0), 1),
    7 * 24 * 60 * 60,
  );
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  target.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  target.searchParams.set('X-Amz-Credential', `${accessKeyId}/${scope}`);
  target.searchParams.set('X-Amz-Date', amzDate);
  target.searchParams.set('X-Amz-Expires', String(seconds));
  target.searchParams.set('X-Amz-SignedHeaders', 'host');
  if (sessionToken)
    target.searchParams.set('X-Amz-Security-Token', sessionToken);

  const canonicalRequest = [
    String(method).toUpperCase(),
    canonicalPath(target.pathname),
    canonicalQuery(target.searchParams),
    `host:${target.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256(canonicalRequest),
  ].join('\n');
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), 's3'),
    'aws4_request',
  );
  const signature = createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');
  target.searchParams.set('X-Amz-Signature', signature);
  return target;
}

/** HEAD the bucket: a read-only, body-free connection and permission check. */
export async function probeS3(
  env = process.env,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = () => new Date(),
  } = {},
) {
  const started = Date.now();
  const required = [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_REGION',
    'S3_BUCKET',
  ];
  const missing = required.filter((name) => !env[name]);
  if (missing.length)
    return probeFailed(
      started,
      `Configuration S3 manquante: ${missing.join(', ')}.`,
    );

  const target = s3Url(env);
  if (!target) return probeFailed(started, 'Configuration S3 invalide.');

  try {
    const signed = signS3Request({
      url: target,
      region: env.AWS_REGION,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      sessionToken: env.AWS_SESSION_TOKEN,
      date: now(),
    });
    const response = await fetchImpl(target, {
      method: 'HEAD',
      headers: signed,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok
      ? probeOk(started, 'S3 répond')
      : probeFailed(started, `S3 : HTTP ${response.status}`);
  } catch (error) {
    return probeFailed(started, safeErrorDetail(error));
  }
}

/** Names B2 needs, in the order a half-configured block should report them. */
const B2_REQUIRED = Object.freeze([
  ['B2_APPLICATION_KEY_ID', 'B2_KEY_ID'],
  ['B2_APPLICATION_KEY', 'B2_APP_KEY'],
  ['B2_BUCKET'],
  ['B2_REGION'],
]);

/**
 * HEAD the B2 bucket the same way `probeS3` does, naming what is missing.
 * A probe reads configuration, so it reports variable names and never values.
 */
export async function probeB2(
  env = process.env,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = () => new Date(),
  } = {},
) {
  const started = Date.now();
  const missing = B2_REQUIRED.filter(
    (names) => !names.some((name) => String(env[name] || '').trim()),
  ).map(([canonical]) => canonical);
  if (missing.length)
    return probeFailed(
      started,
      `Configuration B2 manquante: ${missing.join(', ')}.`,
    );

  const mapped = b2Env(env);
  if (!mapped) return probeFailed(started, 'Configuration B2 invalide.');
  const target = s3Url(mapped);
  if (!target) return probeFailed(started, 'Configuration B2 invalide.');

  try {
    const signed = signS3Request({
      url: target,
      region: mapped.AWS_REGION,
      accessKeyId: mapped.AWS_ACCESS_KEY_ID,
      secretAccessKey: mapped.AWS_SECRET_ACCESS_KEY,
      date: now(),
    });
    const response = await fetchImpl(target, {
      method: 'HEAD',
      headers: signed,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok
      ? probeOk(started, 'B2 répond')
      : probeFailed(started, `B2 : HTTP ${response.status}`);
  } catch (error) {
    return probeFailed(started, safeErrorDetail(error));
  }
}

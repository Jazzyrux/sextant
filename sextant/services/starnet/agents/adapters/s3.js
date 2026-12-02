import { createHash, createHmac } from 'node:crypto';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;
const EMPTY_SHA256 =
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

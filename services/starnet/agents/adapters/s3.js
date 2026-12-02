import { createHash, createHmac } from 'node:crypto';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;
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
 * Presign one object URL (SigV4 query authentication). The signature travels
 * in the URL, so a caller must treat the result as a secret; it is never
 * logged by this repository.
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
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const params = new URLSearchParams(target.search);
  params.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  params.set('X-Amz-Credential', `${accessKeyId}/${scope}`);
  params.set('X-Amz-Date', amzDate);
  params.set(
    'X-Amz-Expires',
    String(Math.max(1, Math.min(604_800, Math.floor(expiresIn)))),
  );
  params.set('X-Amz-SignedHeaders', 'host');
  if (sessionToken) params.set('X-Amz-Security-Token', sessionToken);

  const canonicalQueryString = canonicalQuery(params);
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalPath(target.pathname),
    canonicalQueryString,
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
  const signed = new URL(target.href);
  signed.search = `${canonicalQueryString}&X-Amz-Signature=${signature}`;
  return signed;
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

/**
 * Cloudflare R2 is S3 with a per-account endpoint and the `auto` region.
 * Mapping it onto the generic variable names keeps one signer, one probe and
 * one archive path for every S3-compatible provider.
 */
export const R2_FIELDS = Object.freeze({
  account: ['R2_ACCOUNT_ID', 'CLOUDFLARE_R2_ACCOUNT_ID'],
  accessKeyId: ['R2_ACCESS_KEY_ID', 'CLOUDFLARE_R2_ACCESS_KEY_ID'],
  secretAccessKey: ['R2_SECRET_ACCESS_KEY', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY'],
  bucket: ['R2_BUCKET', 'R2_BUCKET_NAME'],
});

/** First configured name wins; the legacy `CLOUDFLARE_R2_*` names still work. */
export function r2Value(env, names) {
  for (const name of names) {
    const value = String(env?.[name] || '').trim();
    if (value) return value;
  }
  return '';
}

export const B2_FIELDS = Object.freeze({
  applicationKeyId: ['B2_APPLICATION_KEY_ID', 'B2_KEY_ID'],
  applicationKey: ['B2_APPLICATION_KEY', 'B2_APP_KEY'],
  bucket: ['B2_BUCKET'],
  region: ['B2_REGION'],
  endpoint: ['B2_ENDPOINT'],
});

/**
 * Backblaze B2 speaks S3 with a per-region endpoint and the bucket's own
 * region (e.g. `us-west-004`). Mapping it onto the generic names keeps one
 * signer, one probe and one archive path for every provider.
 */
export function b2Env(env = process.env) {
  const accessKeyId = r2Value(env, B2_FIELDS.applicationKeyId);
  const secretAccessKey = r2Value(env, B2_FIELDS.applicationKey);
  const bucket = r2Value(env, B2_FIELDS.bucket);
  const region = r2Value(env, B2_FIELDS.region);
  if (!accessKeyId || !secretAccessKey || !bucket || !region) return null;
  // B2 bucket names: 6–63 characters, lowercase letters, digits and hyphens.
  if (!/^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(bucket)) return null;
  if (!/^[a-z]{2}-[a-z]+-\d{3}$/.test(region)) return null;
  const endpoint =
    r2Value(env, B2_FIELDS.endpoint) ||
    `https://s3.${region}.backblazeb2.com`;
  return {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_REGION: region,
    S3_BUCKET: bucket,
    S3_ENDPOINT: endpoint,
  };
}

/** HEAD the B2 bucket through the shared S3 probe. */
export async function probeB2(env = process.env, options = {}) {
  const started = Date.now();
  const missing = [
    'B2_APPLICATION_KEY_ID',
    'B2_APPLICATION_KEY',
    'B2_BUCKET',
    'B2_REGION',
  ].filter((name) => !String(env[name] || '').trim());
  if (missing.length)
    return probeFailed(
      started,
      `Configuration B2 manquante: ${missing.join(', ')}.`,
    );
  const mapped = b2Env(env);
  if (!mapped) return probeFailed(started, 'Configuration B2 invalide.');
  return probeS3(mapped, options);
}

export function r2Env(env = process.env) {
  const account = r2Value(env, R2_FIELDS.account);
  const accessKeyId = r2Value(env, R2_FIELDS.accessKeyId);
  const secretAccessKey = r2Value(env, R2_FIELDS.secretAccessKey);
  const bucket = r2Value(env, R2_FIELDS.bucket);
  if (!account || !accessKeyId || !secretAccessKey || !bucket) return null;
  // A Cloudflare account id is a 32-character hex token; anything else would
  // build a hostname that cannot belong to the tenant.
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(account)) return null;
  // R2 keeps its own endpoint: a generic `S3_ENDPOINT` belongs to another
  // provider, and pairing it with these keys would upload to the wrong host.
  const endpoint =
    String(env.R2_ENDPOINT || '').trim() ||
    `https://${account}.r2.cloudflarestorage.com`;
  return {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_REGION: 'auto',
    S3_BUCKET: bucket,
    S3_ENDPOINT: endpoint,
  };
}

/** HEAD the R2 bucket through the shared S3 probe. */
export async function probeR2(env = process.env, options = {}) {
  const started = Date.now();
  const missing = Object.entries(R2_FIELDS)
    .filter(([, names]) => !r2Value(env, names))
    .map(([, names]) => names[0]);
  if (missing.length)
    return probeFailed(
      started,
      `Configuration R2 manquante: ${missing.join(', ')}.`,
    );
  const mapped = r2Env(env);
  if (!mapped) return probeFailed(started, 'Configuration R2 invalide.');
  return probeS3(mapped, options);
}

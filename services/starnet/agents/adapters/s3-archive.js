/**
 * Object archive on top of the repository's SigV4 signer.
 *
 * The agents download registers that are hundreds of megabytes and must keep
 * them: `.gev/directories/` grows without an end, and a hosted database is not
 * what this archive needs. An S3-compatible bucket is the scalable answer, so
 * this module holds the read/write side once — `put`, `get`, `list` — and every
 * provider arrives through `archiveConfig` (Cloudflare R2, Backblaze B2, AWS,
 * MinIO). Nothing here returns or prints a credential, and a failure carries the
 * S3 status and error code, never the signed URL.
 */

import { createHash } from 'node:crypto';
import {
  closeSync,
  createWriteStream,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  EMPTY_SHA256,
  b2Env,
  presignS3Url,
  r2Env,
  s3Url,
  signS3Request,
} from './s3.js';

export const DEFAULT_PART_SIZE = 64 * 1024 * 1024;
const MIN_PART_SIZE = 5 * 1024 * 1024;
const MAX_PARTS = 10_000;
const MANIFEST_SUFFIX = '.manifest.json';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function describeFailure(method, status, xml) {
  const code = String(xml || '').match(/<Code>([^<]+)<\/Code>/)?.[1] || '';
  const message =
    String(xml || '').match(/<Message>([^<]+)<\/Message>/)?.[1] || '';
  const detail = [code, message]
    .filter(Boolean)
    .join(' — ')
    .replace(/\s+/g, ' ')
    .replace(/([?&]X-Amz-[A-Za-z-]+=)[^&\s]+/g, '$1[masqué]')
    .slice(0, 180);
  return new Error(`S3 ${method} ${status}${detail ? ` : ${detail}` : ''}`);
}

/**
 * Resolve a usable bucket from either R2 names or the generic S3 names.
 * Returns `null` instead of guessing: a half-configured bucket must not turn
 * into an upload to an unexpected host.
 */
export function archiveConfig(env = process.env) {
  // B2 is the project's primary backend; R2 and any generic S3 endpoint stay
  // supported, and a fully generic `S3_*` block is the local MinIO path.
  const source = b2Env(env) || r2Env(env) || env;
  const base = s3Url(source);
  if (!base) return null;
  const region = String(source.S3_REGION || source.AWS_REGION || '').trim();
  const accessKeyId = String(source.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(source.AWS_SECRET_ACCESS_KEY || '').trim();
  const sessionToken = String(source.AWS_SESSION_TOKEN || '').trim();
  if (!region || !accessKeyId || !secretAccessKey) return null;
  return { base, region, accessKeyId, secretAccessKey, sessionToken };
}

/** Object URL under a bucket base, one encoded segment per key part. */
export function objectUrl(base, key) {
  const url = new URL(base.href);
  const prefix = url.pathname.replace(/\/+$/, '');
  const parts = String(key || '')
    .split('/')
    .filter((part) => part.length > 0);
  if (!parts.length) throw new Error('Clé d’objet vide.');
  url.pathname = `${prefix}/${parts.map((part) => encodeURIComponent(part)).join('/')}`;
  return url;
}

async function s3Call({
  config,
  method = 'GET',
  url,
  body = null,
  headers = {},
  fetchImpl = fetch,
  payloadHash,
}) {
  const payload =
    body === null || body === undefined
      ? null
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(String(body));
  const signed = signS3Request({
    method,
    url,
    region: config.region,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    payloadHash: payloadHash || (payload ? sha256(payload) : EMPTY_SHA256),
    extraHeaders: payload
      ? { ...headers, 'content-length': String(payload.length) }
      : headers,
  });
  const response = await fetchImpl(url, {
    method,
    headers: signed,
    body: payload || undefined,
    redirect: 'manual',
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    await response.body?.cancel().catch(() => {});
    throw describeFailure(method, response.status, detail);
  }
  return response;
}

function readExactly(fd, buffer, offset) {
  let read = 0;
  while (read < buffer.length) {
    const count = readSync(
      fd,
      buffer,
      read,
      buffer.length - read,
      offset + read,
    );
    if (count <= 0) throw new Error('Fichier tronqué pendant la lecture.');
    read += count;
  }
}

function parseUploadId(xml) {
  const match = String(xml).match(/<UploadId>([^<]+)<\/UploadId>/i);
  if (!match) throw new Error('Réponse S3 sans UploadId.');
  return match[1];
}

const decodeXml = (value) =>
  String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** One page of a ListObjectsV2 answer, without an XML dependency. */
export function parseListObjects(xml) {
  const text = String(xml || '');
  const objects = [];
  for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const body = match[1];
    const rawKey = body.match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
    if (!rawKey) continue;
    const etag = body.match(/<ETag>([\s\S]*?)<\/ETag>/)?.[1] || '';
    objects.push({
      key: decodeXml(rawKey),
      size: Number(body.match(/<Size>(\d+)<\/Size>/)?.[1] || 0),
      etag: decodeXml(etag).replace(/^"|"$/g, '') || null,
    });
  }
  return {
    objects,
    truncated: /<IsTruncated>true<\/IsTruncated>/i.test(text),
    nextToken: decodeXml(
      text.match(
        /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/,
      )?.[1] || '',
    ),
  };
}

/** Upload one local file, multipart when it is larger than one part. */
export async function putObjectFile({
  config,
  key,
  file,
  partSize = DEFAULT_PART_SIZE,
  contentType = 'application/octet-stream',
  fetchImpl = fetch,
  onProgress = () => {},
}) {
  if (!Number.isSafeInteger(partSize) || partSize < MIN_PART_SIZE) {
    throw new Error(
      `partSize doit être un entier >= ${MIN_PART_SIZE} octets (reçu : ${partSize}).`,
    );
  }
  const info = statSync(file);
  if (!info.isFile() || info.size <= 0) {
    throw new Error(`Fichier vide ou introuvable : ${file}`);
  }
  const totalParts = Math.max(1, Math.ceil(info.size / partSize));
  if (totalParts > MAX_PARTS) {
    throw new Error(
      `Fichier trop volumineux pour ${MAX_PARTS} parties ; augmente partSize.`,
    );
  }

  const hash = createHash('sha256');
  const fd = openSync(file, 'r');
  const etags = [];
  let uploadId = null;
  let uploaded = 0;

  try {
    if (totalParts === 1) {
      const buffer = Buffer.allocUnsafe(info.size);
      readExactly(fd, buffer, 0);
      hash.update(buffer);
      const response = await s3Call({
        config,
        method: 'PUT',
        url: objectUrl(config.base, key),
        body: buffer,
        headers: { 'content-type': contentType },
        fetchImpl,
      });
      await response.body?.cancel().catch(() => {});
      uploaded = buffer.length;
      onProgress({ part: 1, parts: 1, uploaded, total: info.size, key });
    } else {
      const createUrl = objectUrl(config.base, key);
      createUrl.searchParams.set('uploads', '');
      const created = await s3Call({
        config,
        method: 'POST',
        url: createUrl,
        fetchImpl,
      });
      uploadId = parseUploadId(await created.text());
      await created.body?.cancel().catch(() => {});

      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const offset = (partNumber - 1) * partSize;
        const length = Math.min(partSize, info.size - offset);
        const buffer = Buffer.allocUnsafe(length);
        readExactly(fd, buffer, offset);
        hash.update(buffer);

        const partUrl = objectUrl(config.base, key);
        partUrl.searchParams.set('partNumber', String(partNumber));
        partUrl.searchParams.set('uploadId', uploadId);
        const response = await s3Call({
          config,
          method: 'PUT',
          url: partUrl,
          body: buffer,
          headers: { 'content-type': contentType },
          fetchImpl,
        });
        await response.body?.cancel().catch(() => {});
        const etag = response.headers.get('etag');
        if (!etag) throw new Error(`Partie ${partNumber} sans ETag.`);
        etags.push({ partNumber, etag });
        uploaded += length;
        onProgress({
          part: partNumber,
          parts: totalParts,
          uploaded,
          total: info.size,
          key,
        });
      }

      const xml = [
        '<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">',
        ...etags.map(
          ({ partNumber, etag }) =>
            `<Part><PartNumber>${partNumber}</PartNumber><ETag>${etag}</ETag></Part>`,
        ),
        '</CompleteMultipartUpload>',
      ].join('');
      const completeUrl = objectUrl(config.base, key);
      completeUrl.searchParams.set('uploadId', uploadId);
      const completed = await s3Call({
        config,
        method: 'POST',
        url: completeUrl,
        body: xml,
        headers: { 'content-type': 'application/xml' },
        fetchImpl,
      });
      await completed.body?.cancel().catch(() => {});
      uploadId = null;
    }
  } catch (error) {
    if (uploadId) {
      const abortUrl = objectUrl(config.base, key);
      abortUrl.searchParams.set('uploadId', uploadId);
      await s3Call({
        config,
        method: 'DELETE',
        url: abortUrl,
        fetchImpl,
      }).catch(() => {});
    }
    throw error;
  } finally {
    closeSync(fd);
  }

  const manifest = {
    version: 1,
    key,
    size: info.size,
    sha256: hash.digest('hex'),
    parts: totalParts,
    partSize,
    uploadedAt: new Date().toISOString(),
    source: basename(file),
  };
  const written = await s3Call({
    config,
    method: 'PUT',
    url: objectUrl(config.base, `${key}${MANIFEST_SUFFIX}`),
    body: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    headers: { 'content-type': 'application/json' },
    fetchImpl,
  });
  await written.body?.cancel().catch(() => {});
  return manifest;
}

/** The manifest written beside an object, or `null` when there is none. */
export async function readManifest({ config, key, fetchImpl = fetch }) {
  try {
    const response = await s3Call({
      config,
      method: 'GET',
      url: objectUrl(config.base, `${key}${MANIFEST_SUFFIX}`),
      fetchImpl,
    });
    return JSON.parse(await response.text());
  } catch {
    return null;
  }
}

/** Download one object to a file, verifying its manifest when there is one. */
export async function getObjectFile({
  config,
  key,
  file,
  fetchImpl = fetch,
  verify = true,
  onProgress = () => {},
}) {
  const manifest = verify
    ? await readManifest({ config, key, fetchImpl })
    : null;
  const response = await s3Call({
    config,
    method: 'GET',
    url: objectUrl(config.base, key),
    fetchImpl,
  });
  if (!response.body) throw new Error('Réponse S3 vide.');

  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.part`;
  const hash = createHash('sha256');
  let received = 0;
  const hasher = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      onProgress({ received, total: manifest?.size ?? null, key });
      callback(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(response.body),
      hasher,
      createWriteStream(temporary, { mode: 0o600 }),
    );
    const digest = hash.digest('hex');
    if (
      manifest &&
      (manifest.sha256 !== digest || manifest.size !== received)
    ) {
      throw new Error(
        `Objet corrompu : ${received} octets reçus, empreinte ${digest.slice(0, 12)}…`,
      );
    }
    renameSync(temporary, file);
    return {
      file,
      size: received,
      sha256: digest,
      verified: Boolean(manifest),
    };
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * Create the bucket when the endpoint allows it (MinIO, a test server). A real
 * provider usually answers 409/403 here: the bucket already exists or the key
 * may not create one, which is not a failure for an archive.
 */
export async function ensureBucket({ config, fetchImpl = fetch }) {
  const response = await fetchImpl(config.base, {
    method: 'PUT',
    headers: signS3Request({
      method: 'PUT',
      url: config.base,
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      sessionToken: config.sessionToken,
    }),
    redirect: 'manual',
  });
  await response.body?.cancel().catch(() => {});
  return {
    created: response.ok,
    status: response.status,
    detail: response.ok
      ? 'bucket créé'
      : response.status === 409 || response.status === 403
        ? 'bucket déjà présent ou création non permise'
        : `HTTP ${response.status}`,
  };
}

/** Does the object exist, and at what size? A missing object is not an error. */
export async function headObject({ config, key, fetchImpl = fetch }) {
  try {
    const response = await s3Call({
      config,
      method: 'HEAD',
      url: objectUrl(config.base, key),
      fetchImpl,
    });
    const size = Number(response.headers.get('content-length'));
    await response.body?.cancel().catch(() => {});
    return {
      exists: true,
      size: Number.isFinite(size) ? size : null,
      etag: (response.headers.get('etag') || '').replace(/^"|"$/g, '') || null,
    };
  } catch (error) {
    if (/S3 HEAD 404/.test(String(error?.message || error))) {
      return { exists: false, size: null, etag: null };
    }
    throw error;
  }
}

/** Time-limited read URL for one object (SigV4 query authentication). */
export function signedObjectUrl({
  config,
  key,
  expiresIn = 3600,
  method = 'GET',
  date,
}) {
  return presignS3Url({
    url: objectUrl(config.base, key),
    region: config.region,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    expiresIn,
    method,
    ...(date ? { date } : {}),
  });
}

/** One ListObjectsV2 page. Call again with `nextToken` while `truncated`. */
export async function listObjectsPage({
  config,
  prefix = '',
  token = '',
  fetchImpl = fetch,
}) {
  const url = new URL(config.base.href);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('max-keys', '1000');
  if (prefix) url.searchParams.set('prefix', prefix);
  if (token) url.searchParams.set('continuation-token', token);
  const response = await s3Call({ config, method: 'GET', url, fetchImpl });
  return parseListObjects(await response.text());
}

/** Every object under a prefix, following the continuation tokens. */
export async function listAllObjects({
  config,
  prefix = '',
  fetchImpl = fetch,
  maxPages = 100,
} = {}) {
  const objects = [];
  let token = '';
  for (let page = 0; page < maxPages; page += 1) {
    const result = await listObjectsPage({
      config,
      prefix,
      token,
      fetchImpl,
    });
    objects.push(...result.objects);
    if (!result.truncated || !result.nextToken) break;
    token = result.nextToken;
  }
  return objects;
}

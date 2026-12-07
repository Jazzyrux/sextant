import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import {
  archiveConfig,
  getObjectFile,
  listAllObjects,
  objectUrl,
  parseListObjects,
  putObjectFile,
} from './s3-archive.js';

const R2_ENV = {
  CLOUDFLARE_R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  CLOUDFLARE_R2_ACCESS_KEY_ID: 'r2-key-id',
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET_NAME: 'sextant-archives',
};

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function jsonResponse(payload, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(payload),
    body: null,
  };
}

function bodyResponse(buffer) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => '"etag-1"' },
    text: async () => '',
    body: Readable.toWeb(Readable.from([buffer])),
  };
}

test('archiveConfig maps R2 names to a path-style S3 configuration', () => {
  const config = archiveConfig(R2_ENV);
  assert.ok(config);
  assert.equal(config.region, 'auto');
  assert.equal(
    config.base.href,
    'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/sextant-archives',
  );
  assert.equal(config.accessKeyId, 'r2-key-id');
  assert.equal(archiveConfig({ R2_BUCKET_NAME: 'x' }), null);
  assert.equal(
    archiveConfig({ ...R2_ENV, CLOUDFLARE_R2_SECRET_ACCESS_KEY: '' }),
    null,
  );
  const generic = archiveConfig({
    AWS_ACCESS_KEY_ID: 'a',
    AWS_SECRET_ACCESS_KEY: 'b',
    AWS_REGION: 'eu-central-003',
    S3_BUCKET: 'bucket',
    S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
  });
  assert.equal(
    generic.base.href,
    'https://s3.eu-central-003.backblazeb2.com/bucket',
  );
});

test('objectUrl keeps one encoded segment per key part', () => {
  const url = objectUrl(
    new URL('https://example.r2.cloudflarestorage.com/bucket'),
    'directories/brreg enheter/enheter.csv.gz',
  );
  assert.equal(
    url.pathname,
    '/bucket/directories/brreg%20enheter/enheter.csv.gz',
  );
  assert.throws(
    () => objectUrl(new URL('https://x/b'), ''),
    /Clé d’objet vide/,
  );
});

test('parseListObjects reads keys, sizes and continuation', () => {
  const page = parseListObjects(`<?xml version="1.0"?>
    <ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>tok/en+1</NextContinuationToken>
      <Contents><Key>a/b.csv.gz</Key><Size>42</Size><ETag>&quot;etag-a&quot;</ETag></Contents>
      <Contents><Key>x&amp;y.bin</Key><Size>7</Size><ETag>&quot;etag-b&quot;</ETag></Contents>
    </ListBucketResult>`);
  assert.deepEqual(page.objects, [
    { key: 'a/b.csv.gz', size: 42, etag: 'etag-a' },
    { key: 'x&y.bin', size: 7, etag: 'etag-b' },
  ]);
  assert.equal(page.truncated, true);
  assert.equal(page.nextToken, 'tok/en+1');
});

test('putObjectFile uploads one small file then writes its manifest', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-archive-one-'));
  try {
    const file = join(directory, 'registre.csv');
    const payload = Buffer.from('id,nom\n1,Alpha\n');
    writeFileSync(file, payload);
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
      return { ok: true, status: 200, headers: { get: () => null } };
    };
    const config = archiveConfig(R2_ENV);
    const manifest = await putObjectFile({
      config,
      key: 'directories/registre.csv',
      file,
      fetchImpl,
    });
    assert.equal(manifest.sha256, sha256(payload));
    assert.equal(manifest.size, payload.length);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].init.method, 'PUT');
    assert.match(
      calls[0].url,
      /^https:\/\/0123456789abcdef0123456789abcdef\.r2\.cloudflarestorage\.com\/sextant-archives\/directories\/registre\.csv$/,
    );
    assert.match(calls[1].url, /registre\.csv\.manifest\.json$/);
    assert.match(
      calls[0].init.headers.Authorization,
      /^AWS4-HMAC-SHA256 Credential=r2-key-id\/\d{8}\/auto\/s3\/aws4_request/,
    );
    assert.equal(JSON.stringify(manifest).includes('r2-secret'), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('putObjectFile streams a multipart upload for a large file', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-archive-multi-'));
  try {
    const file = join(directory, 'monde.positions.bin');
    const partSize = 5 * 1024 * 1024;
    const payload = Buffer.alloc(partSize * 2 + 1024, 7);
    writeFileSync(file, payload);
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('uploads=')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            '<InitiateMultipartUploadResult><UploadId>up-1</UploadId></InitiateMultipartUploadResult>',
        };
      }
      return { ok: true, status: 200, headers: { get: () => '"etag-part"' } };
    };
    const manifest = await putObjectFile({
      config: archiveConfig(R2_ENV),
      key: 'world/monde.positions.bin',
      file,
      partSize,
      fetchImpl,
    });
    assert.equal(manifest.parts, 3);
    assert.equal(manifest.sha256, sha256(payload));
    assert.equal(manifest.size, statSync(file).size);
    const parts = calls.filter((call) => call.url.includes('partNumber='));
    assert.equal(parts.length, 3);
    assert.match(parts[0].url, /partNumber=1&uploadId=up-1/);
    const complete = calls.find(
      (call) =>
        call.url.includes('uploadId=up-1') && call.init.method === 'POST',
    );
    assert.ok(complete);
    assert.equal((String(complete.init.body).match(/<Part>/g) || []).length, 3);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('getObjectFile verifies the manifest and rejects a mismatch', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-archive-get-'));
  try {
    const config = archiveConfig(R2_ENV);
    const payload = Buffer.from('registre restauré\n');
    const destination = join(directory, 'out', 'registre.csv');
    const fetchImpl = async (url) => {
      if (String(url).endsWith('.manifest.json')) {
        return jsonResponse({
          key: 'directories/registre.csv',
          size: payload.length,
          sha256: sha256(payload),
        });
      }
      return bodyResponse(payload);
    };
    const result = await getObjectFile({
      config,
      key: 'directories/registre.csv',
      file: destination,
      fetchImpl,
    });
    assert.equal(result.verified, true);
    assert.deepEqual(readFileSync(destination), payload);

    const corrupt = async (url) => {
      if (String(url).endsWith('.manifest.json')) {
        return jsonResponse({
          key: 'x',
          size: payload.length,
          sha256: 'deadbeef',
        });
      }
      return bodyResponse(payload);
    };
    await assert.rejects(
      getObjectFile({
        config,
        key: 'directories/registre.csv',
        file: join(directory, 'corrupt.csv'),
        fetchImpl: corrupt,
      }),
      /corrompu/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('listAllObjects follows continuation tokens', async () => {
  let page = 0;
  const fetchImpl = async () => {
    page += 1;
    if (page === 1) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () =>
          '<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>t2</NextContinuationToken><Contents><Key>a</Key><Size>1</Size></Contents></ListBucketResult>',
        body: null,
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>b</Key><Size>2</Size></Contents></ListBucketResult>',
      body: null,
    };
  };
  const objects = await listAllObjects({
    config: archiveConfig(R2_ENV),
    prefix: '',
    fetchImpl,
  });
  assert.deepEqual(
    objects.map((object) => object.key),
    ['a', 'b'],
  );
  assert.equal(page, 2);
});

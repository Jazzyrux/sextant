import test from 'node:test';
import assert from 'node:assert/strict';
import { presignS3Url, probeR2, probeS3, r2Env, signS3Request } from './s3.js';

const env = {
  AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
  AWS_SECRET_ACCESS_KEY: 'secret-example',
  AWS_REGION: 'eu-west-1',
  S3_BUCKET: 'reports',
};

const emptyBody = { cancel: async () => {} };

test('S3 signs and HEADs the bucket without exposing credentials', async () => {
  let captured;
  const result = await probeS3(env, {
    now: () => new Date('2026-01-02T03:04:05Z'),
    fetchImpl: async (url, init) => {
      captured = { url: String(url), init };
      return { ok: true, status: 200, body: emptyBody };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(captured.url, 'https://reports.s3.eu-west-1.amazonaws.com/');
  assert.equal(captured.init.method, 'HEAD');
  assert.match(
    captured.init.headers.Authorization,
    /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20260102\/eu-west-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
  );
  assert.equal(captured.init.headers['x-amz-date'], '20260102T030405Z');
  assert.equal(JSON.stringify(result).includes('secret-example'), false);
});

test('S3 uses path style for a custom localhost endpoint', async () => {
  let captured;
  const result = await probeS3(
    { ...env, S3_ENDPOINT: 'http://127.0.0.1:9000' },
    {
      fetchImpl: async (url) => {
        captured = String(url);
        return { ok: true, status: 200, body: emptyBody };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(captured, 'http://127.0.0.1:9000/reports');
});

test('R2 maps its account and keys onto the shared S3 signer', async () => {
  const mapped = r2Env({
    R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    R2_ACCESS_KEY_ID: 'r2-key',
    R2_SECRET_ACCESS_KEY: 'r2-secret',
    R2_BUCKET: 'sextant-archives',
  });
  assert.equal(mapped.AWS_REGION, 'auto');
  assert.equal(mapped.S3_BUCKET, 'sextant-archives');
  assert.equal(
    mapped.S3_ENDPOINT,
    'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
  );
  assert.equal(r2Env({ R2_ACCOUNT_ID: 'abc' }), null);
  // The legacy names of the admin vault are still understood.
  assert.equal(
    r2Env({
      CLOUDFLARE_R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      CLOUDFLARE_R2_ACCESS_KEY_ID: 'r2-key',
      CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'r2-secret',
      R2_BUCKET_NAME: 'sextant-archives',
    }).S3_BUCKET,
    'sextant-archives',
  );

  let captured;
  const result = await probeR2(
    {
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      R2_ACCESS_KEY_ID: 'r2-key',
      R2_SECRET_ACCESS_KEY: 'r2-secret',
      R2_BUCKET: 'sextant-archives',
    },
    {
      fetchImpl: async (url) => {
        captured = String(url);
        return { ok: true, status: 200, body: emptyBody };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(
    captured,
    'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/sextant-archives',
  );

  const missing = await probeR2({});
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /Configuration R2 manquante/);
});

test('a presigned URL is signed, bounded and never carries the secret', () => {
  const signed = presignS3Url({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/a b.txt'),
    region: 'eu-west-1',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'secret-example',
    expiresIn: 900,
    date: new Date('2026-01-02T03:04:05Z'),
  });
  assert.match(signed.search, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(
    signed.search,
    /X-Amz-Credential=AKIDEXAMPLE%2F20260102%2Feu-west-1%2Fs3%2Faws4_request/,
  );
  assert.match(signed.search, /X-Amz-Date=20260102T030405Z/);
  assert.match(signed.search, /X-Amz-Expires=900/);
  assert.match(signed.search, /X-Amz-SignedHeaders=host/);
  assert.match(signed.search, /X-Amz-Signature=[0-9a-f]{64}$/);
  assert.equal(signed.href.includes('secret-example'), false);
  assert.match(signed.pathname, /a%20b\.txt$/);

  const other = presignS3Url({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/a b.txt'),
    region: 'eu-west-1',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'another-secret',
    expiresIn: 900,
    date: new Date('2026-01-02T03:04:05Z'),
  });
  assert.notEqual(signed.search, other.search);
  const bounded = presignS3Url({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/x'),
    region: 'auto',
    accessKeyId: 'k',
    secretAccessKey: 's',
    expiresIn: 10_000_000,
  });
  assert.match(bounded.search, /X-Amz-Expires=604800/);
});

test('S3 reports a denied or unreachable bucket without leaking the request', async () => {
  const denied = await probeS3(env, {
    fetchImpl: async () => ({ ok: false, status: 403, body: emptyBody }),
  });
  assert.equal(denied.ok, false);
  assert.match(denied.detail, /403/);

  const broken = await probeS3(env, {
    fetchImpl: async () => {
      throw new Error(
        'request failed for https://reports/?X-Amz-Signature=abc',
      );
    },
  });
  assert.equal(broken.ok, false);
  assert.equal(JSON.stringify(broken).includes('X-Amz-Signature=abc'), false);
});

test('S3 refuses incomplete configuration and signs a deterministic vector', async () => {
  const missing = await probeS3({}, {});
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /Configuration S3 manquante/);

  const signed = signS3Request({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/'),
    region: 'eu-west-1',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'secret-example',
    date: new Date('2026-01-02T03:04:05Z'),
  });
  assert.match(
    signed.Authorization,
    /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20260102\/eu-west-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
  );
  const second = signS3Request({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/'),
    region: 'eu-west-1',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'secret-example',
    date: new Date('2026-01-02T03:04:05Z'),
  });
  assert.equal(signed.Authorization, second.Authorization);
  const otherKey = signS3Request({
    url: new URL('https://reports.s3.eu-west-1.amazonaws.com/'),
    region: 'eu-west-1',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'other-secret',
    date: new Date('2026-01-02T03:04:05Z'),
  });
  assert.notEqual(signed.Authorization, otherKey.Authorization);
});

test('S3 signer matches the documented AWS test vector', () => {
  const signed = signS3Request({
    method: 'GET',
    url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
    region: 'us-east-1',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    extraHeaders: { range: 'bytes=0-9' },
    date: new Date('2013-05-24T00:00:00Z'),
  });
  assert.equal(
    signed.Authorization,
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
  );
});

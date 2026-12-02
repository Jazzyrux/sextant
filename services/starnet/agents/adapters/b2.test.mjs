import assert from 'node:assert/strict';
import test from 'node:test';

import { archiveConfig } from './s3-archive.js';
import { b2Env, probeB2 } from './s3.js';

const B2 = Object.freeze({
  B2_APPLICATION_KEY_ID: 'key-id',
  B2_APPLICATION_KEY: 'app-key',
  B2_BUCKET: 'sextant-archives',
  B2_REGION: 'eu-central-003',
});

const R2 = Object.freeze({
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'r2-bucket',
});

const GENERIC = Object.freeze({
  AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
  AWS_SECRET_ACCESS_KEY: 'aws-secret',
  AWS_REGION: 'us-east-1',
  S3_BUCKET: 'generic-bucket',
  S3_ENDPOINT: 'http://127.0.0.1:9000',
});

test('B2 maps onto the generic S3 names with the endpoint derived from the region', () => {
  const mapped = b2Env({ ...B2 });
  assert.deepEqual(mapped, {
    AWS_ACCESS_KEY_ID: 'key-id',
    AWS_SECRET_ACCESS_KEY: 'app-key',
    AWS_REGION: 'eu-central-003',
    S3_BUCKET: 'sextant-archives',
    S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
  });
});

test('B2 accepts its legacy key names and an explicit endpoint', () => {
  const mapped = b2Env({
    B2_KEY_ID: 'legacy-id',
    B2_APP_KEY: 'legacy-key',
    B2_BUCKET: 'legacy-bucket',
    B2_REGION: 'us-west-004',
    B2_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
  });
  assert.equal(mapped.AWS_ACCESS_KEY_ID, 'legacy-id');
  assert.equal(mapped.S3_ENDPOINT, 'https://s3.us-west-004.backblazeb2.com');
});

test('an invalid region never becomes an endpoint', () => {
  for (const region of ['us-west', 'eu-central-003x', 'auto', 'EU-CENTRAL-003', 'us-west-03']) {
    assert.equal(b2Env({ ...B2, B2_REGION: region }), null, region);
  }
});

test('an invalid bucket name is refused instead of guessed', () => {
  for (const bucket of ['ab', 'UPPER CASE', 'bucket/with/slash', 'bucket_name!']) {
    assert.equal(b2Env({ ...B2, B2_BUCKET: bucket }), null, bucket);
  }
});

test('each missing variable keeps B2 unconfigured and names itself in the probe', async () => {
  for (const name of Object.keys(B2)) {
    const env = { ...B2 };
    delete env[name];
    assert.equal(b2Env(env), null, name);
    const probe = await probeB2(env);
    assert.equal(probe.ok, false, name);
    assert.match(probe.detail, new RegExp(name), name);
  }
});

test('the B2 probe never leaks a key, and fails safely without a fetch', async () => {
  const probe = await probeB2(
    { ...B2 },
    {
      fetchImpl: async () => {
        throw new Error('getaddrinfo ENOTFOUND s3.eu-central-003.backblazeb2.com');
      },
      timeoutMs: 5,
    },
  );
  assert.equal(probe.ok, false);
  assert.equal(JSON.stringify(probe).includes('app-key'), false);
});

test('archiveConfig prefers B2, then R2, then a generic S3 endpoint', () => {
  const all = archiveConfig({ ...GENERIC, ...R2, ...B2 });
  assert.equal(all.base.host, 's3.eu-central-003.backblazeb2.com');
  assert.equal(all.region, 'eu-central-003');

  const r2AndGeneric = archiveConfig({ ...GENERIC, ...R2 });
  assert.match(r2AndGeneric.base.host, /r2\.cloudflarestorage\.com$/);
  assert.equal(r2AndGeneric.region, 'auto');

  const generic = archiveConfig({ ...GENERIC });
  assert.equal(generic.base.host, '127.0.0.1:9000');
  assert.equal(generic.region, 'us-east-1');

  assert.equal(archiveConfig({}), null);
});

test('a half-configured B2 falls through to R2 instead of uploading to the wrong host', () => {
  const config = archiveConfig({ ...R2, B2_BUCKET: 'sextant-archives', B2_REGION: 'eu-central-003' });
  assert.match(config.base.host, /r2\.cloudflarestorage\.com$/);
});

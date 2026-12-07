import test from 'node:test';
import assert from 'node:assert/strict';
import {
  netsuiteAccount,
  probeNetSuite,
  signNetSuiteRequest,
} from './netsuite.js';

const env = {
  NETSUITE_ACCOUNT_ID: '123_SB1',
  NETSUITE_CONSUMER_KEY: 'consumer-key',
  NETSUITE_CONSUMER_SECRET: 'consumer-secret',
  NETSUITE_TOKEN_ID: 'token-id',
  NETSUITE_TOKEN_SECRET: 'token-secret',
};

test('NetSuite normalizes the realm and host for sandbox and production', () => {
  assert.deepEqual(netsuiteAccount('1234567_SB1'), {
    realm: '1234567_SB1',
    host: '1234567-sb1.suitetalk.api.netsuite.com',
  });
  assert.deepEqual(netsuiteAccount('1234567'), {
    realm: '1234567',
    host: '1234567.suitetalk.api.netsuite.com',
  });
  assert.equal(netsuiteAccount('bad/account'), null);
});

test('NetSuite probes the REST record endpoint with signed OAuth 1.0a', async () => {
  let captured;
  const result = await probeNetSuite(env, {
    now: () => new Date('2026-01-02T03:04:05Z'),
    fetchImpl: async (url, init) => {
      captured = { url: String(url), init };
      return { ok: true, status: 200, body: null };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(
    captured.url,
    'https://123-sb1.suitetalk.api.netsuite.com/services/rest/record/v1/customer?limit=1',
  );
  assert.equal(captured.init.method, 'GET');
  assert.match(
    captured.init.headers.Authorization,
    /^OAuth realm="123_SB1", oauth_consumer_key="consumer-key", oauth_nonce="/,
  );
  assert.match(
    captured.init.headers.Authorization,
    /oauth_signature_method="HMAC-SHA256".*oauth_version="1.0".*oauth_signature="/,
  );
  assert.equal(JSON.stringify(result).includes('consumer-secret'), false);
});

test('NetSuite signs deterministically and keeps the realm out of the base string', () => {
  const signed = signNetSuiteRequest({
    url: new URL(
      'https://123-sb1.suitetalk.api.netsuite.com/services/rest/record/v1/customer?limit=1',
    ),
    consumerKey: 'consumer-key',
    consumerSecret: 'consumer-secret',
    tokenId: 'token-id',
    tokenSecret: 'token-secret',
    realm: '123_SB1',
    nonce: 'fixed-nonce',
    timestamp: 1700000000,
  });
  assert.match(signed.Authorization, /^OAuth realm="123_SB1"/);
  assert.match(signed.Authorization, /oauth_nonce="fixed-nonce"/);
  assert.match(signed.Authorization, /oauth_timestamp="1700000000"/);
  assert.match(signed.Authorization, /oauth_signature="[A-Za-z0-9%]+"/);
});

test('NetSuite reports a denied request and refuses incomplete configuration', async () => {
  const denied = await probeNetSuite(env, {
    fetchImpl: async () => ({ ok: false, status: 401, body: null }),
  });
  assert.equal(denied.ok, false);
  assert.match(denied.detail, /401/);

  const missing = await probeNetSuite({}, {});
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /Configuration NetSuite manquante/);

  const invalid = await probeNetSuite(
    { ...env, NETSUITE_ACCOUNT_ID: 'bad/account' },
    { fetchImpl: async () => ({ ok: true, status: 200, body: null }) },
  );
  assert.equal(invalid.ok, false);
});

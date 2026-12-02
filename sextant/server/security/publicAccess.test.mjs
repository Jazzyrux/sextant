import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  resolvePublicAccessConfig,
  createPublicAccessMiddleware,
  isSecurePublicRequest,
  createSessionToken,
  verifySessionToken,
} from './publicAccess.js';

function response() {
  const state = { status: 0, headers: {}, body: '' };
  return {
    state,
    writeHead(status, headers = {}) {
      state.status = status;
      for (const [name, value] of Object.entries(headers))
        state.headers[String(name).toLowerCase()] = value;
    },
    setHeader(name, value) {
      state.headers[String(name).toLowerCase()] = value;
    },
    end(body = '') {
      state.body = String(body);
    },
  };
}

function request({
  url = '/',
  authorization,
  cookie,
  accept,
  method = 'GET',
  body,
  forwardedProto,
  forwardedFor,
  encrypted = false,
  remoteAddress = '127.0.0.1',
} = {}) {
  const req = {
    url,
    method,
    headers: {
      ...(authorization ? { authorization } : {}),
      ...(cookie ? { cookie } : {}),
      ...(accept ? { accept } : {}),
      ...(forwardedProto ? { 'x-forwarded-proto': forwardedProto } : {}),
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    socket: { encrypted, remoteAddress },
  };
  if (body !== undefined)
    req[Symbol.asyncIterator] = async function* () {
      yield Buffer.from(String(body));
    };
  return req;
}

function config(overrides = {}) {
  const hash = hashPassword('correct horse battery staple');
  return {
    enabled: true,
    user: 'owner',
    passwordHash: hash,
    origin: 'https://app.example',
    trustProxyTls: true,
    directTls: false,
    ...overrides,
  };
}

test('scrypt hashes are salted and verify only the right password', () => {
  const first = hashPassword('correct horse battery staple');
  const second = hashPassword('correct horse battery staple');
  assert.notEqual(first, second);
  assert.match(first, /^scrypt:\d+:\d+:\d+:/);
  assert.equal(first.includes('$'), false);
  assert.equal(verifyPassword('correct horse battery staple', first), true);
  const [prefix, N, r, p, salt, digest] = first.split(':');
  const legacy = `${prefix}$${N}$${r}$${p}$${salt}$${digest}`;
  assert.equal(verifyPassword('correct horse battery staple', legacy), true);
  assert.equal(verifyPassword('wrong', first), false);
  assert.equal(
    verifyPassword('correct horse battery staple', 'not-a-hash'),
    false,
  );
});

test('public access is disabled by default and fails closed when incomplete', () => {
  assert.equal(resolvePublicAccessConfig({}).enabled, false);
  assert.throws(
    () =>
      resolvePublicAccessConfig({
        GEV_PUBLIC_ACCESS: '1',
        GEV_AUTH_USER: 'owner',
      }),
    /Accès public refusé/,
  );
  assert.throws(
    () =>
      resolvePublicAccessConfig({
        GEV_PUBLIC_ACCESS: '1',
        GEV_AUTH_USER: 'owner',
        GEV_AUTH_PASSWORD_HASH: hashPassword('secret'),
        GEV_PUBLIC_ORIGIN: 'http://app.example',
        GEV_TRUST_PROXY_TLS: '1',
      }),
    /https/,
  );
  assert.throws(
    () =>
      resolvePublicAccessConfig({
        GEV_PUBLIC_ACCESS: '1',
        GEV_AUTH_USER: 'owner',
        GEV_AUTH_PASSWORD_HASH: hashPassword('secret'),
        GEV_PUBLIC_ORIGIN: 'https://app.example',
      }),
    /TLS requis/,
  );
  assert.throws(
    () =>
      resolvePublicAccessConfig({
        GEV_PUBLIC_ACCESS: '1',
        GEV_AUTH_USER: 'owner',
        GEV_AUTH_PASSWORD_HASH: hashPassword('secret'),
        GEV_PUBLIC_ORIGIN: 'https://app.example',
        GEV_TRUST_PROXY_TLS: '1',
        HOST: '0.0.0.0',
      }),
    /HOST doit être loopback/,
  );
});

test('a complete proxy-TLS configuration is accepted without a direct certificate', () => {
  const resolved = resolvePublicAccessConfig({
    GEV_PUBLIC_ACCESS: '1',
    GEV_AUTH_USER: 'owner',
    GEV_AUTH_PASSWORD_HASH: hashPassword('secret'),
    GEV_PUBLIC_ORIGIN: 'https://app.example/',
    GEV_TRUST_PROXY_TLS: '1',
  });
  assert.equal(resolved.enabled, true);
  assert.equal(resolved.origin, 'https://app.example');
  assert.equal(resolved.trustProxyTls, true);
  assert.equal(resolved.directTls, false);
});

test('proxy TLS is trusted only from loopback and only with https', () => {
  const accepted = config();
  assert.equal(
    isSecurePublicRequest(
      request({
        forwardedProto: 'https',
        remoteAddress: '::ffff:127.0.0.1',
      }),
      accepted,
    ),
    true,
  );
  assert.equal(
    isSecurePublicRequest(
      request({ forwardedProto: 'http', remoteAddress: '127.0.0.1' }),
      accepted,
    ),
    false,
  );
  assert.equal(
    isSecurePublicRequest(
      request({ forwardedProto: 'https', remoteAddress: '203.0.113.9' }),
      accepted,
    ),
    false,
  );
  assert.equal(
    isSecurePublicRequest(
      request({ encrypted: true, remoteAddress: '203.0.113.9' }),
      accepted,
    ),
    true,
  );
});

test('the gate challenges, rejects plaintext, and accepts valid Basic auth', () => {
  const gate = createPublicAccessMiddleware(config());
  const encrypted = { forwardedProto: 'https' };
  const noTls = response();
  let next = 0;
  gate(request(), noTls, () => (next += 1));
  assert.equal(noTls.state.status, 426);
  assert.equal(next, 0);

  const challenged = response();
  gate(request(encrypted), challenged, () => (next += 1));
  assert.equal(challenged.state.status, 401);
  assert.match(challenged.state.headers['www-authenticate'], /Basic realm/);
  assert.match(
    challenged.state.headers['strict-transport-security'],
    /max-age/,
  );
  assert.equal(next, 0);

  const accepted = response();
  gate(
    request({
      ...encrypted,
      authorization: `Basic ${Buffer.from('owner:correct horse battery staple').toString('base64')}`,
    }),
    accepted,
    () => (next += 1),
  );
  assert.equal(accepted.state.status, 0);
  assert.equal(next, 1);
});

test('the webhook bypasses Basic auth but still requires TLS; healthz is public', () => {
  const gate = createPublicAccessMiddleware(config());
  let next = 0;
  const plaintext = response();
  gate(request({ url: '/api/billing/webhook' }), plaintext, () => (next += 1));
  assert.equal(plaintext.state.status, 426);
  assert.equal(next, 0);

  const webhook = response();
  gate(
    request({ url: '/api/billing/webhook', forwardedProto: 'https' }),
    webhook,
    () => (next += 1),
  );
  assert.equal(next, 1);

  const health = response();
  gate(request({ url: '/healthz' }), health, () => (next += 1));
  assert.equal(health.state.status, 200);
  assert.equal(health.state.body, '{"ok":true}');
});

test('repeated failed attempts are rate limited', () => {
  const gate = createPublicAccessMiddleware(config(), { maxFailures: 2 });
  const headers = { forwardedProto: 'https' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const refused = response();
    gate(
      request({
        ...headers,
        authorization: `Basic ${Buffer.from('owner:wrong').toString('base64')}`,
      }),
      refused,
      () => {},
    );
    assert.equal(refused.state.status, 401);
  }
  const limited = response();
  gate(request(headers), limited, () => {});
  assert.equal(limited.state.status, 429);
  assert.equal(limited.state.headers['retry-after'], '300');
});

test('session tokens are signed, expire, and survive a valid cookie', () => {
  const current = config();
  const now = Date.now();
  const token = createSessionToken(current, { now, ttlMs: 60_000 });
  assert.equal(verifySessionToken(token, current, { now }), true);
  assert.equal(verifySessionToken(token, current, { now: now + 61_000 }), false);
  assert.equal(verifySessionToken(`${token}x`, current, { now }), false);
  const changed = config();
  assert.equal(verifySessionToken(token, changed, { now }), false);
});

test('a browser gets a login page, while API clients keep the Basic challenge', () => {
  const gate = createPublicAccessMiddleware(config());
  let next = 0;
  const browser = response();
  gate(
    request({ accept: 'text/html', forwardedProto: 'https' }),
    browser,
    () => (next += 1),
  );
  assert.equal(browser.state.status, 200);
  assert.match(browser.state.body, /Se connecter/);
  assert.match(browser.state.body, /\/api\/auth\/login/);
  assert.match(browser.state.headers['content-security-policy'], /default-src/);
  assert.equal(next, 0);

  const api = response();
  gate(request({ forwardedProto: 'https' }), api, () => (next += 1));
  assert.equal(api.state.status, 401);
  assert.match(api.state.headers['www-authenticate'], /Basic realm/);
  assert.equal(next, 0);
});

test('login POST emits an HttpOnly session cookie and accepts that cookie', async () => {
  const current = config();
  const gate = createPublicAccessMiddleware(current);
  let next = 0;
  const login = response();
  gate(
    request({
      url: '/api/auth/login',
      method: 'POST',
      body: 'user=owner&password=correct+horse+battery+staple',
      accept: 'text/html',
      forwardedProto: 'https',
    }),
    login,
    () => (next += 1),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(login.state.status, 303);
  assert.match(login.state.headers['set-cookie'], /gev_session=v1\./);
  assert.match(login.state.headers['set-cookie'], /HttpOnly/);
  assert.match(login.state.headers['set-cookie'], /Secure/);
  const token = /gev_session=([^;]+)/.exec(
    login.state.headers['set-cookie'],
  )?.[1];
  const accepted = response();
  gate(
    request({
      cookie: `gev_session=${token}`,
      forwardedProto: 'https',
    }),
    accepted,
    () => (next += 1),
  );
  assert.equal(accepted.state.status, 0);
  assert.equal(next, 1);
});

test('behind the trusted proxy, failures are bucketed by client address', () => {
  const gate = createPublicAccessMiddleware(config(), { maxFailures: 2 });
  const headers = { forwardedProto: 'https', forwardedFor: '198.51.100.7' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const refused = response();
    gate(
      request({
        ...headers,
        authorization: `Basic ${Buffer.from('owner:wrong').toString('base64')}`,
      }),
      refused,
      () => {},
    );
    assert.equal(refused.state.status, 401);
  }
  const sameClient = response();
  gate(request(headers), sameClient, () => {});
  assert.equal(sameClient.state.status, 429);

  const otherClient = response();
  gate(
    request({ ...headers, forwardedFor: '198.51.100.8' }),
    otherClient,
    () => {},
  );
  assert.equal(otherClient.state.status, 401);
});

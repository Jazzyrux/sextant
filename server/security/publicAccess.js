import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { isIP } from 'node:net';

/**
 * Public checkout access control.
 *
 * This is deliberately a single-operator HTTP Basic gate over TLS, not a
 * multi-user account system. It protects the whole Vite app when
 * GEV_PUBLIC_ACCESS=1; the Stripe webhook is the only application route that
 * bypasses it because Stripe authenticates with its signature instead.
 *
 * A public launch must supply either a direct TLS certificate
 * (GEV_TLS_CERT_FILE + GEV_TLS_KEY_FILE) or a trusted local reverse proxy that
 * terminates TLS (GEV_TRUST_PROXY_TLS=1 + X-Forwarded-Proto: https). The gate
 * fails closed at startup if the mode is enabled without credentials or TLS.
 */

export const PUBLIC_ACCESS_AUTHENTICATED = Symbol.for(
  'sextant.publicAccessAuthenticated',
);

const HASH_PREFIX = 'scrypt';
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_BYTES = 32;
const MAX_FAILURES = 20;
const FAILURE_WINDOW_MS = 5 * 60 * 1000;
const MAX_REMEMBERED_PEERS = 2_000;
const SESSION_COOKIE = 'gev_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_BODY_LIMIT = 8 * 1024;

function configError(message, code = 'PUBLIC_ACCESS_CONFIG') {
  return Object.assign(new Error(message), { code });
}

export function hashPassword(
  password,
  { salt = randomBytes(16), N = SCRYPT_N, r = SCRYPT_R, p = SCRYPT_P } = {},
) {
  const value = String(password ?? '');
  if (!value) throw configError('Le mot de passe est vide.');
  if (salt.length < 16 || salt.length > 64)
    throw configError('Le sel scrypt doit faire entre 16 et 64 octets.');
  const derived = scryptSync(value, salt, KEY_BYTES, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });
  // Colons, not `$`: Vite expands `$NAME` in .env values, which would corrupt
  // the salt/hash segment. Colons are inert in dotenv and in base64.
  return `${HASH_PREFIX}:${N}:${r}:${p}:${salt.toString('base64')}:${derived.toString('base64')}`;
}

function parsePasswordHash(encoded) {
  const text = String(encoded || '').trim();
  // Accept the older `$`-separated form too, so an already-generated hash is
  // not silently invalidated; new hashes use the dotenv-safe colon form.
  const parts = text.split(text.startsWith(`${HASH_PREFIX}$`) ? '$' : ':');
  if (parts.length !== 6 || parts[0] !== HASH_PREFIX)
    throw configError('GEV_AUTH_PASSWORD_HASH doit être un hash scrypt.');
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (
    !Number.isInteger(N) ||
    N < 2 ** 14 ||
    N > 2 ** 18 ||
    !Number.isInteger(r) ||
    r < 8 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 4 ||
    salt.length < 16 ||
    salt.length > 64 ||
    expected.length < 16 ||
    expected.length > 64
  )
    throw configError('Paramètres du hash scrypt invalides.');
  return { N, r, p, salt, expected };
}

export function verifyPassword(password, encoded) {
  let parsed;
  try {
    parsed = parsePasswordHash(encoded);
  } catch {
    return false;
  }
  try {
    const actual = scryptSync(
      String(password ?? ''),
      parsed.salt,
      parsed.expected.length,
      {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: 64 * 1024 * 1024,
      },
    );
    return timingSafeEqual(actual, parsed.expected);
  } catch {
    return false;
  }
}

function equalText(left, right) {
  const a = createHash('sha256').update(String(left)).digest();
  const b = createHash('sha256').update(String(right)).digest();
  return timingSafeEqual(a, b);
}

export function isLoopbackAddress(address) {
  const value = String(address || '').toLowerCase();
  return (
    value === '127.0.0.1' ||
    value === '::1' ||
    value === '::ffff:127.0.0.1' ||
    value.startsWith('127.')
  );
}

export function resolvePublicAccessConfig(env = process.env) {
  const raw = String(env.GEV_PUBLIC_ACCESS || '')
    .trim()
    .toLowerCase();
  const enabled = ['1', 'true', 'yes', 'on'].includes(raw);
  if (!enabled) return Object.freeze({ enabled: false });

  const user = String(env.GEV_AUTH_USER || '').trim();
  const passwordHash = String(env.GEV_AUTH_PASSWORD_HASH || '').trim();
  const origin = String(env.GEV_PUBLIC_ORIGIN || '')
    .trim()
    .replace(/\/+$/, '');
  const certFile = String(env.GEV_TLS_CERT_FILE || '').trim();
  const keyFile = String(env.GEV_TLS_KEY_FILE || '').trim();
  const trustProxyTls =
    String(env.GEV_TRUST_PROXY_TLS || '')
      .trim()
      .toLowerCase() === '1';
  const errors = [];

  if (!user) errors.push('GEV_AUTH_USER absent');
  else if (user.length > 128 || user.includes(':'))
    errors.push('GEV_AUTH_USER doit être unique et sans « : »');
  if (!passwordHash) errors.push('GEV_AUTH_PASSWORD_HASH absent');
  else {
    try {
      parsePasswordHash(passwordHash);
    } catch {
      errors.push('GEV_AUTH_PASSWORD_HASH invalide (format scrypt)');
    }
  }
  if (!origin) errors.push('GEV_PUBLIC_ORIGIN absent');
  else {
    try {
      const parsed = new URL(origin);
      if (
        parsed.protocol !== 'https:' ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      )
        errors.push(
          'GEV_PUBLIC_ORIGIN doit être une origine https sans chemin',
        );
    } catch {
      errors.push('GEV_PUBLIC_ORIGIN invalide');
    }
  }
  if (Boolean(certFile) !== Boolean(keyFile))
    errors.push(
      'GEV_TLS_CERT_FILE et GEV_TLS_KEY_FILE doivent être fournis ensemble',
    );
  if (!certFile && !trustProxyTls)
    errors.push(
      'TLS requis : fournissez les certificats ou activez GEV_TRUST_PROXY_TLS=1 derrière un proxy local',
    );
  // With a trusted forwarding header, the app must not be reachable directly:
  // otherwise a client could spoof X-Forwarded-Proto and bypass the TLS check.
  const bindHost = String(env.HOST || 'localhost')
    .trim()
    .toLowerCase();
  if (
    trustProxyTls &&
    !['localhost', '127.0.0.1', '::1', '[::1]'].includes(bindHost)
  )
    errors.push(
      'HOST doit être loopback quand GEV_TRUST_PROXY_TLS=1 (ne publiez pas le port Vite)',
    );
  if (errors.length)
    throw configError(
      `Accès public refusé (${errors.join('; ')}). Aucun checkout n’est exposé.`,
    );

  return Object.freeze({
    enabled: true,
    user,
    passwordHash,
    origin,
    trustProxyTls,
    directTls: Boolean(certFile && keyFile),
  });
}

function parseBasicHeader(header) {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(String(header || ''));
  if (!match) return null;
  let decoded;
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8');
  } catch {
    return null;
  }
  const colon = decoded.indexOf(':');
  if (colon < 1) return null;
  return {
    user: decoded.slice(0, colon),
    password: decoded.slice(colon + 1),
  };
}

function authorizedBasic(req, config) {
  const credentials = parseBasicHeader(req.headers?.authorization);
  return Boolean(
    credentials &&
    equalText(credentials.user, config.user) &&
    verifyPassword(credentials.password, config.passwordHash),
  );
}

function sessionSignature(payload, config) {
  return createHmac('sha256', config.passwordHash)
    .update(`sextant-session-v1.${payload}`)
    .digest();
}

export function createSessionToken(
  config,
  { now = Date.now(), ttlMs = SESSION_TTL_MS } = {},
) {
  const payload = Buffer.from(
    JSON.stringify({ u: config.user, exp: now + ttlMs }),
  ).toString('base64url');
  return `v1.${payload}.${sessionSignature(payload, config).toString('base64url')}`;
}

export function verifySessionToken(token, config, { now = Date.now() } = {}) {
  const match = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(
    String(token || ''),
  );
  if (!match) return false;
  const expected = sessionSignature(match[1], config);
  let actual;
  try {
    actual = Buffer.from(match[2], 'base64url');
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return false;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  return Boolean(
    payload &&
    equalText(payload.u, config.user) &&
    Number.isFinite(payload.exp) &&
    payload.exp > now,
  );
}

function parseCookies(header) {
  const cookies = new Map();
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name || cookies.has(name)) continue;
    try {
      cookies.set(name, decodeURIComponent(value));
    } catch {
      cookies.set(name, value);
    }
  }
  return cookies;
}

function authorizedSession(req, config) {
  return verifySessionToken(
    parseCookies(req.headers?.cookie).get(SESSION_COOKIE),
    config,
  );
}

function authorizedRequest(req, config) {
  return authorizedBasic(req, config) || authorizedSession(req, config);
}

function wantsHtml(req) {
  const accept = String(req.headers?.accept || '');
  return (
    accept.includes('text/html') ||
    String(req.headers?.['sec-fetch-dest'] || '') === 'document'
  );
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loginHtml({ error = false } = {}) {
  const message = error
    ? '<p class="error" role="alert">Identifiant ou mot de passe incorrect.</p>'
    : '';
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Connexion · Sextant</title>
  <meta name="robots" content="noindex,nofollow" />
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #050b12; color: #dbe7f1; font: 16px/1.5 ui-sans-serif, system-ui, sans-serif; }
    main { width: min(420px, calc(100vw - 32px)); padding: 32px; border: 1px solid #1d3444; border-radius: 18px; background: #09131c; box-shadow: 0 24px 80px #0008; }
    .mark { display: inline-flex; align-items: center; gap: 10px; margin-bottom: 24px; color: #7ee0c2; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; font-size: 12px; }
    .mark i { width: 10px; height: 10px; border-radius: 50%; background: #7ee0c2; box-shadow: 0 0 18px #7ee0c2; }
    h1 { margin: 0 0 8px; font-size: 28px; letter-spacing: -.03em; }
    p { margin: 0 0 22px; color: #8ca4b7; }
    label { display: block; margin: 14px 0 6px; color: #a9bfcd; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; }
    input { width: 100%; padding: 12px 13px; border: 1px solid #284557; border-radius: 9px; background: #050d14; color: #eef7ff; font: inherit; }
    input:focus { outline: 2px solid #7ee0c2; outline-offset: 1px; border-color: transparent; }
    button { width: 100%; margin-top: 24px; padding: 13px; border: 0; border-radius: 9px; background: #7ee0c2; color: #04100c; font: inherit; font-weight: 800; letter-spacing: .04em; cursor: pointer; }
    button:hover { background: #a2f3d9; }
    .error { margin: 0 0 12px; padding: 10px 12px; border: 1px solid #6d2b31; border-radius: 8px; background: #2a1013; color: #ffb3ba; }
    .foot { margin: 20px 0 0; color: #62798b; font-size: 12px; }
  </style>
</head>
<body>
  <main>
    <div class="mark"><i aria-hidden="true"></i> Sextant · accès privé</div>
    <h1>Se connecter</h1>
    <p>Espace propriétaire de la carte, des agents et des sources de données.</p>
    ${message}
    <form method="post" action="/api/auth/login">
      <label for="user">Identifiant</label>
      <input id="user" name="user" type="text" autocomplete="username" required autofocus />
      <label for="password">Mot de passe</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required />
      <button type="submit">ENTRER</button>
    </form>
    <p class="foot">Session propriétaire limitée à 12 heures. Les secrets restent côté serveur.</p>
  </main>
</body>
</html>`;
}

function sendLoginPage(res, { status = 200, error = false } = {}) {
  const body = loginHtml({ error });
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000',
  });
  res.end(body);
}

function sendRedirect(res, location, cookie = null) {
  res.writeHead(303, {
    Location: location,
    'Cache-Control': 'no-store',
    ...(cookie ? { 'Set-Cookie': cookie } : {}),
  });
  res.end();
}

function sessionCookie(token, { clear = false } = {}) {
  const maxAge = clear ? 0 : Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE}=${encodeURIComponent(token || '')}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

async function readLoginForm(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > LOGIN_BODY_LIMIT) throw new Error('Corps trop volumineux.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return new URLSearchParams(text);
}

async function handleLogin(
  req,
  res,
  config,
  { blocked, rememberFailure, failures },
) {
  const peer = authPeer(req, config);
  const timestamp = Date.now();
  if (blocked(peer, timestamp)) {
    sendJson(
      res,
      429,
      { 'Retry-After': '300' },
      {
        error: 'Trop de tentatives d’authentification.',
        code: 'AUTH_RATE_LIMITED',
      },
    );
    return;
  }
  let form;
  try {
    form = await readLoginForm(req);
  } catch {
    sendLoginPage(res, { status: 400, error: true });
    return;
  }
  const user = form.get('user') || '';
  const password = form.get('password') || '';
  if (
    !equalText(user, config.user) ||
    !verifyPassword(password, config.passwordHash)
  ) {
    rememberFailure(peer, timestamp);
    sendLoginPage(res, { status: 401, error: true });
    return;
  }
  failures.delete(peer);
  sendRedirect(res, '/', sessionCookie(createSessionToken(config)));
}

function rejectUpgrade(socket, status) {
  const reason = status === 426 ? 'TLS Required' : 'Unauthorized';
  const headers = [
    `HTTP/1.1 ${status} ${reason}`,
    'Connection: close',
    'Content-Length: 0',
    ...(status === 401
      ? ['WWW-Authenticate: Basic realm="Sextant", charset="UTF-8"']
      : ['Upgrade: TLS/1.2']),
    '',
    '',
  ].join('\r\n');
  try {
    socket.write(headers);
  } catch {
    // The peer may already be gone; closing it is still the safe outcome.
  }
  socket.destroy();
}

function requestPath(req) {
  try {
    return (
      new URL(req.url || '/', 'http://localhost').pathname.replace(
        /\/+$/,
        '',
      ) || '/'
    );
  } catch {
    return '/';
  }
}

function forwardedProto(req) {
  const raw = req.headers?.['x-forwarded-proto'];
  return String(Array.isArray(raw) ? raw[0] : raw || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
}

export function isSecurePublicRequest(req, config) {
  if (req.socket?.encrypted === true) return true;
  if (!config.trustProxyTls) return false;
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
  return forwardedProto(req) === 'https';
}

function authPeer(req, config) {
  const remote = String(req.socket?.remoteAddress || 'unknown');
  // Behind the documented loopback TLS proxy every socket is 127.0.0.1. Use
  // the proxy's client address so one attacker cannot exhaust the owner's
  // bucket, but only when the direct peer really is the trusted loopback. The
  // last X-Forwarded-For entry is the one Caddy appended; earlier entries are
  // client-controlled. Direct TLS never trusts a forwarding header here.
  if (config.trustProxyTls && isLoopbackAddress(remote)) {
    const raw = req.headers?.['x-forwarded-for'];
    const values = String(Array.isArray(raw) ? raw[raw.length - 1] : raw || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const candidate = values.at(-1);
    if (candidate && candidate.length <= 64 && isIP(candidate))
      return candidate;
    const real = String(req.headers?.['x-real-ip'] || '').trim();
    if (real && real.length <= 64 && isIP(real)) return real;
  }
  return remote;
}

function sendJson(res, status, headers, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

/**
 * Build the gate middleware. Exported separately so the 401/403/429 paths can
 * be tested without booting Vite.
 */
export function createPublicAccessMiddleware(
  config,
  { now = Date.now, maxFailures = MAX_FAILURES } = {},
) {
  if (!config?.enabled) return (_req, _res, next) => next?.();
  const failures = new Map();

  const failureState = (peer, timestamp) => {
    const entry = failures.get(peer);
    if (!entry || timestamp - entry.startedAt > FAILURE_WINDOW_MS) {
      failures.delete(peer);
      return { count: 0, startedAt: timestamp };
    }
    return entry;
  };
  const blocked = (peer, timestamp) =>
    failureState(peer, timestamp).count >= maxFailures;
  const rememberFailure = (peer, timestamp) => {
    const entry = failureState(peer, timestamp);
    if (failures.size >= MAX_REMEMBERED_PEERS && !failures.has(peer)) {
      for (const [key, value] of failures)
        if (timestamp - value.startedAt > FAILURE_WINDOW_MS)
          failures.delete(key);
      // Keep the map bounded even when an attacker rotates fresh addresses.
      // Evicting the oldest peer is best-effort rate limiting, not an identity
      // guarantee; MAX_REMEMBERED_PEERS exists to protect process memory.
      if (failures.size >= MAX_REMEMBERED_PEERS) {
        const oldest = failures.keys().next().value;
        if (oldest !== undefined) failures.delete(oldest);
      }
    }
    failures.set(peer, { count: entry.count + 1, startedAt: entry.startedAt });
  };

  return (req, res, next) => {
    const path = requestPath(req);
    // A minimal health probe carries no application data and is useful to a
    // container/Caddy check. It is intentionally the ONLY unauthenticated,
    // non-webhook path.
    if (path === '/healthz') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end('{"ok":true}');
      return;
    }

    const secure = isSecurePublicRequest(req, config);
    if (!secure) {
      sendJson(
        res,
        426,
        { Upgrade: 'TLS/1.2', Connection: 'close' },
        {
          error: 'TLS est requis pour cet accès public.',
          code: 'TLS_REQUIRED',
        },
      );
      return;
    }
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');

    // Stripe cannot send Basic credentials; the billing route authenticates the
    // request itself with the webhook signature over the raw body.
    if (path === '/api/billing/webhook') {
      next?.();
      return;
    }

    // A browser gets a real login page instead of a native Basic prompt. The
    // page and its POST are the only HTML-facing public routes besides the
    // health probe and the signature-verified webhook.
    if (req.method === 'GET' && path === '/login') {
      if (authorizedRequest(req, config)) sendRedirect(res, '/');
      else sendLoginPage(res);
      return;
    }
    if (req.method === 'POST' && path === '/api/auth/login') {
      void handleLogin(req, res, config, {
        blocked,
        rememberFailure,
        failures,
      }).catch(() => sendLoginPage(res, { status: 400, error: true }));
      return;
    }
    if (
      (req.method === 'POST' || req.method === 'GET') &&
      path === '/api/auth/logout'
    ) {
      sendRedirect(res, '/login', sessionCookie('', { clear: true }));
      return;
    }

    const peer = authPeer(req, config);
    const timestamp = now();
    if (blocked(peer, timestamp)) {
      sendJson(
        res,
        429,
        { 'Retry-After': '300' },
        {
          error: 'Trop de tentatives d’authentification.',
          code: 'AUTH_RATE_LIMITED',
        },
      );
      return;
    }
    if (!authorizedRequest(req, config)) {
      rememberFailure(peer, timestamp);
      if (wantsHtml(req)) {
        sendLoginPage(res);
        return;
      }
      sendJson(
        res,
        401,
        {
          'WWW-Authenticate': 'Basic realm="Sextant", charset="UTF-8"',
          Vary: 'Authorization',
        },
        { error: 'Authentification requise.', code: 'AUTH_REQUIRED' },
      );
      return;
    }
    failures.delete(peer);
    // A private route can fail closed when mounted outside this gate: the
    // marker is only set after TLS and Basic authentication succeed.
    req[PUBLIC_ACCESS_AUTHENTICATED] = config;
    next?.();
  };
}

/**
 * Vite plugin. When disabled (the local default) it is a no-op, preserving the
 * existing localhost workflow. When enabled it refuses to construct without a
 * complete, TLS-backed configuration rather than exposing checkout by mistake.
 */
export function publicAccessPlugin({ env = process.env } = {}) {
  const config = resolvePublicAccessConfig(env);
  const install = (server, { hmr = false } = {}) => {
    if (!config.enabled) return;
    server.middlewares.use(createPublicAccessMiddleware(config));

    // Vite's HMR websocket is an upgrade, not an HTTP middleware request. An
    // unauthenticated visitor must not reach it: source modules and HMR events
    // deserve the same gate as the page. Vite adds its own upgrade listener, so
    // prepend ours; an authorized upgrade returns to it unchanged. `vite
    // preview` has no HMR socket, so it gets no upgrade listener (which could
    // otherwise leave an authorized preview websocket waiting forever).
    const httpServer = server.httpServer;
    if (hmr && httpServer?.prependListener)
      httpServer.prependListener('upgrade', (req, socket) => {
        if (!isSecurePublicRequest(req, config)) {
          rejectUpgrade(socket, 426);
          return;
        }
        if (!authorizedRequest(req, config)) rejectUpgrade(socket, 401);
      });
  };
  return {
    name: 'public-access',
    configureServer: (server) => install(server, { hmr: true }),
    configurePreviewServer: (server) => install(server, { hmr: false }),
  };
}

export { MAX_FAILURES, FAILURE_WINDOW_MS };

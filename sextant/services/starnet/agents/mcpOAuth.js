/**
 * The OAuth dance for an MCP server, done by the server, not by hand.
 *
 * An MCP server that answers 401 usually publishes what it wants: a
 * `/.well-known/oauth-protected-resource` document naming its authorization
 * server, and that server's metadata naming a **dynamic client registration**
 * endpoint (RFC 7591), an authorization endpoint and a token endpoint. That is
 * a protocol, not a form to fill in: a client can register itself and then ask
 * for a token.
 *
 * Two steps need a human, and only one of them needs this code:
 *
 *   register the client   ->  here, over HTTP, no account required
 *   approve the access    ->  the owner's browser, once per host
 *   exchange the code     ->  here, with the PKCE verifier kept on this machine
 *
 * So this module registers, builds the exact consent URL, and finishes the
 * exchange when the browser comes back. The token it receives is written to the
 * encrypted vault, never to a file this module owns.
 */

import { existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { enqueueMcpRequeue, markHostProvided } from './mcpTokenAgent.js';
import { hostOf, saveMcpToken } from './mcpTokens.js';
import { readJsonFile, withFileLock, writeJsonFile } from './stateLock.js';

export const MCP_CLIENT_STORE = () =>
  process.env.GEV_MCP_OAUTH_STORE || '.gev/credentials/mcp-clients.json';

export const OAUTH_REDIRECT = () =>
  process.env.GEV_MCP_OAUTH_REDIRECT ||
  'http://127.0.0.1:4173/api/businesses/integration/oauth/callback';

const base64url = (buffer) =>
  Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const timeout = (ms) => AbortSignal.timeout(ms);

async function getJson(url) {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: timeout(8_000),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function postForm(url, fields, { secret = null } = {}) {
  const body = new URLSearchParams(fields).toString();
  const headers = {
    'content-type': 'application/x-www-form-urlencoded',
    accept: 'application/json',
  };
  if (secret) headers.authorization = `Basic ${Buffer.from(`${fields.client_id}:${secret}`).toString('base64')}`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: timeout(15_000),
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // A token endpoint that answers HTML is an endpoint that refused.
    }
    return { status: response.status, json, text: text.slice(0, 240) };
  } catch (error) {
    return { status: 0, json: null, text: `${error?.name || error}: ${error?.message || ''}`.slice(0, 240) };
  }
}

async function postJson(url, payload) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: timeout(15_000),
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Registration that answers HTML is a registration that refused.
    }
    return { status: response.status, json, text: text.slice(0, 240) };
  } catch (error) {
    return { status: 0, json: null, text: `${error?.name || error}: ${error?.message || ''}`.slice(0, 240) };
  }
}

/** What a host announces about its own authorization. */
export async function discoverOAuth(host) {
  const name = hostOf(`https://${host}`) || String(host || '');
  const resource = await getJson(`https://${name}/.well-known/oauth-protected-resource`);
  const servers = Array.isArray(resource?.authorization_servers)
    ? resource.authorization_servers
    : [];
  const issuer = servers[0] || `https://${name}`;
  const metadata =
    (await getJson(`${issuer}/.well-known/oauth-authorization-server`)) ||
    (await getJson(`${issuer}/.well-known/openid-configuration`));
  return {
    host: name,
    issuer,
    scopes: Array.isArray(resource?.scopes_supported) ? resource.scopes_supported : [],
    metadata: metadata || null,
  };
}

function storePath(file) {
  return resolve(file || MCP_CLIENT_STORE());
}

function readStore(file) {
  const parsed = readJsonFile(storePath(file));
  return parsed && typeof parsed === 'object'
    ? { clients: parsed.clients || {}, pending: parsed.pending || {} }
    : { clients: {}, pending: {} };
}

function writeStore(file, value) {
  writeJsonFile(storePath(file), value);
}

/**
 * Register this server as a client of that host, once.
 *
 * The result is not a credential for the owner's data: it only identifies
 * Sextant so the consent page can name it. The token comes later, after the
 * owner approves.
 */
export async function registerClient({ host, file = null, fetchImpl = fetch } = {}) {
  const discovery = await discoverOAuth(host);
  if (!discovery.metadata?.registration_endpoint)
    return { ok: false, host: discovery.host, reason: 'aucune inscription client publiée', discovery };
  const answer = await postJson(discovery.metadata.registration_endpoint, {
    client_name: 'Sextant (local)',
    redirect_uris: [OAUTH_REDIRECT()],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
  if (!answer.json?.client_id)
    return {
      ok: false,
      host: discovery.host,
      reason: `inscription refusée (${answer.status}) ${answer.json?.error_description || answer.text}`.slice(0, 220),
      discovery,
    };
  const record = {
    host: discovery.host,
    issuer: discovery.issuer,
    scopes: discovery.scopes,
    authorization_endpoint: discovery.metadata.authorization_endpoint || null,
    token_endpoint: discovery.metadata.token_endpoint || null,
    client_id: answer.json.client_id,
    client_secret: answer.json.client_secret || null,
    registeredAt: Date.now(),
  };
  withFileLock(
    storePath(file),
    (current) => {
      const store = current && typeof current === 'object' ? current : { clients: {}, pending: {} };
      store.clients = { ...(store.clients || {}), [record.host]: record };
      store.pending = store.pending || {};
      return store;
    },
    { timeoutMs: 10_000 },
  );
  return { ok: true, ...record };
}

/**
 * The exact URL the owner has to open, with PKCE prepared and kept here.
 *
 * Nothing is sent yet: this is the request, addressed and signed. Opening it
 * and approving is the owner's act, and the code comes back to our callback.
 */
export async function beginAuthorization({ host, resource = null, file = null, now = Date.now() } = {}) {
  const name = hostOf(`https://${host}`) || String(host || '');
  const store = readStore(file);
  let client = store.clients[name];
  if (!client) {
    const registered = await registerClient({ host: name, file });
    if (!registered.ok) return { ok: false, host: name, reason: registered.reason };
    client = store.clients[name] || readStore(file).clients[name];
  }
  if (!client?.authorization_endpoint || !client?.token_endpoint)
    return { ok: false, host: name, reason: 'ce serveur ne publie pas de point d’autorisation' };
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  const state = base64url(randomBytes(16));
  withFileLock(
    storePath(file),
    (current) => {
      const next = current && typeof current === 'object' ? current : { clients: {}, pending: {} };
      next.pending = next.pending || {};
      // Old attempts are noise: a pending entry is only useful while the
      // browser tab is open.
      for (const [key, entry] of Object.entries(next.pending))
        if (now - (Number(entry?.at) || 0) > 3_600_000) delete next.pending[key];
      next.pending[state] = { host: name, verifier, at: now, resource };
      return next;
    },
    { timeoutMs: 10_000 },
  );
  const url = new URL(client.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', client.client_id);
  url.searchParams.set('redirect_uri', OAUTH_REDIRECT());
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (client.scopes?.length) url.searchParams.set('scope', client.scopes.join(' '));
  // RFC 8707: the token is for one resource, and an MCP server names it. Some
  // authorization servers refuse the request outright without it.
  const target = resource || client.resource || null;
  if (target) url.searchParams.set('resource', target);
  return { ok: true, host: name, state, url: url.toString(), tokenEndpoint: client.token_endpoint, resource: target };
}

/**
 * Finish the exchange the browser came back with.
 *
 * The token goes straight to the vault and the host goes back in the army's
 * queue; nothing here keeps a copy.
 */
export async function completeAuthorization({
  code,
  state,
  file = null,
  queueFile = null,
  env = process.env,
  now = Date.now(),
} = {}) {
  const store = readStore(file);
  const pending = store.pending?.[String(state || '')];
  if (!pending) return { ok: false, reason: 'state inconnu ou expiré : relance la connexion' };
  const client = store.clients?.[pending.host];
  if (!client) return { ok: false, reason: 'client non enregistré pour cet hôte' };
  const answer = await postForm(client.token_endpoint, {
    grant_type: 'authorization_code',
    code: String(code || ''),
    redirect_uri: OAUTH_REDIRECT(),
    client_id: client.client_id,
    code_verifier: pending.verifier,
    ...(pending.resource ? { resource: pending.resource } : {}),
  }, { secret: client.client_secret });
  if (!answer.json?.access_token)
    return {
      ok: false,
      host: pending.host,
      reason: `jeton refusé (${answer.status}) ${answer.json?.error_description || answer.json?.error || answer.text}`.slice(0, 240),
    };
  const saved = saveMcpToken(
    { host: pending.host, token: answer.json.access_token, scheme: 'Bearer' },
    { env },
  );
  enqueueMcpRequeue({ host: pending.host, queueFile, at: now });
  markHostProvided({ host: pending.host, now });
  withFileLock(
    storePath(file),
    (current) => {
      const next = current && typeof current === 'object' ? current : { clients: {}, pending: {} };
      next.pending = next.pending || {};
      delete next.pending[String(state)];
      next.clients = next.clients || {};
      next.clients[pending.host] = {
        ...client,
        lastTokenAt: now,
        refreshToken: Boolean(answer.json.refresh_token),
      };
      return next;
    },
    { timeoutMs: 10_000 },
  );
  return {
    ok: true,
    host: pending.host,
    provider: saved.provider,
    expiresIn: Number(answer.json.expires_in) || null,
    refreshed: Boolean(answer.json.refresh_token),
  };
}

/**
 * A grant that needs nobody: `client_credentials`.
 *
 * Rare on MCP servers — the token would not be tied to the owner's data — but
 * when a host announces it, asking is legitimate and immediate.
 */
export async function clientCredentialsToken({ host, file = null, env = process.env } = {}) {
  const name = hostOf(`https://${host}`) || String(host || '');
  const store = readStore(file);
  const client = store.clients?.[name];
  if (!client?.token_endpoint)
    return { ok: false, host: name, reason: 'aucun client enregistré : lance d’abord beginAuthorization' };
  const answer = await postForm(client.token_endpoint, {
    grant_type: 'client_credentials',
    client_id: client.client_id,
    ...(client.scopes?.length ? { scope: client.scopes.join(' ') } : {}),
  }, { secret: client.client_secret });
  if (!answer.json?.access_token)
    return {
      ok: false,
      host: name,
      reason: `grant non accordé (${answer.status}) ${answer.json?.error_description || answer.json?.error || answer.text}`.slice(0, 220),
    };
  const saved = saveMcpToken(
    { host: name, token: answer.json.access_token, scheme: 'Bearer' },
    { env },
  );
  return { ok: true, host: name, provider: saved.provider, expiresIn: Number(answer.json.expires_in) || null };
}

/** What is registered, without any secret. */
export function oauthStatus({ file = null } = {}) {
  const store = readStore(file);
  return {
    file: storePath(file),
    registered: Object.values(store.clients || {}).map((client) => ({
      host: client.host,
      clientId: Boolean(client.client_id),
      registeredAt: client.registeredAt || null,
      lastTokenAt: client.lastTokenAt || null,
    })),
    pending: Object.entries(store.pending || {}).map(([state, entry]) => ({
      state: state.slice(0, 6),
      host: entry.host,
      at: entry.at,
    })),
  };
}

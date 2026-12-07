/**
 * MCP tokens, one per host.
 *
 * A server that answers 401 is not a dead end: it says which scheme it wants,
 * and the token is a thing the owner can paste. This module is the only place
 * that turns such a token into an `Authorization` header, and it keeps the
 * value in the encrypted connection vault — never in a roadmap file, a log, the
 * army state or a prompt.
 *
 * The provider id is derived from the host (`mcp-<host-slug>`) so the same
 * token covers every server of that host, which is what a 401 usually means.
 */

import {
  connectionValues,
  createConnectionVault,
  validateConnectionValues,
} from '../../../server/security/connectionVault.js';

export const MCP_TOKEN_FIELD = 'MCP_TOKEN';
export const MCP_SCHEME_FIELD = 'MCP_AUTH_SCHEME';
export const DEFAULT_SCHEME = 'Bearer';

/** The host of an endpoint, lower-cased. Empty when it is not a URL. */
export function hostOf(endpoint) {
  try {
    return new URL(String(endpoint || '')).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** A hostname, not a path or an empty string. */
export function isHostname(host) {
  const text = String(host || '').toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(text);
}

/** A stable vault provider id for one host, or null when there is no host. */
export function providerIdForHost(host) {
  if (!isHostname(host)) return null;
  const slug = String(host || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  if (!slug) return null;
  const id = `mcp-${slug}`;
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : null;
}

/**
 * The token stored for this endpoint's host, if any.
 *
 * Reads the vault, never a plain file. A missing or unreadable vault answers
 * `null`: no token is not an error, it is the state of most hosts.
 */
export function mcpTokenFor(endpoint, { env = process.env } = {}) {
  const host = hostOf(endpoint);
  const provider = providerIdForHost(host);
  if (!provider) return null;
  let values;
  try {
    values = connectionValues(provider, { env });
  } catch {
    return null;
  }
  const token = String(values?.[MCP_TOKEN_FIELD] || '').trim();
  if (!token) return null;
  const scheme = String(values?.[MCP_SCHEME_FIELD] || DEFAULT_SCHEME).trim();
  return { provider, host, token, scheme: scheme || DEFAULT_SCHEME };
}

/**
 * The header value for a stored token.
 *
 * `Basic` is sent as-is because the vault holds the already-encoded value: this
 * module never invents credentials, it only forwards what the owner supplied.
 */
export function headerFor(auth) {
  if (!auth?.token) return null;
  const scheme = String(auth.scheme || DEFAULT_SCHEME).trim();
  const value = String(auth.token).trim();
  if (!value) return null;
  return scheme ? `${scheme} ${value}` : value;
}

/**
 * Store a token for one host. The value is validated by the vault itself
 * (length, control characters, field name) and encrypted there; what comes back
 * is metadata, never the token.
 */
export function saveMcpToken(
  { endpoint = null, host = null, token, scheme = DEFAULT_SCHEME } = {},
  { env = process.env } = {},
) {
  const target = hostOf(endpoint) || String(host || '').toLowerCase().trim();
  const provider = providerIdForHost(target);
  if (!provider)
    throw Object.assign(new Error('Hôte inconnu : aucun jeton ne peut y être rattaché.'), {
      code: 'INVALID_HOST',
    });
  const values = validateConnectionValues({
    [MCP_TOKEN_FIELD]: String(token || ''),
    [MCP_SCHEME_FIELD]: String(scheme || DEFAULT_SCHEME),
  });
  let vault;
  try {
    vault = createConnectionVault({ env });
    const metadata = vault.write(provider, 'mcp', values);
    return { provider, host: target, field: MCP_TOKEN_FIELD, ...metadata };
  } finally {
    vault?.close();
  }
}

/** Whether a token exists for this host, without returning it. */
export function hasTokenFor(endpoint, options = {}) {
  return Boolean(mcpTokenFor(endpoint, options));
}

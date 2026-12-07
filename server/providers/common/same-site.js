import {
  admitSameSiteRequest,
  admitSelfOriginRequest,
} from '../../../src/localRequestGate.mjs';
import { PUBLIC_ACCESS_AUTHENTICATED } from '../../security/publicAccess.js';

/**
 * Cross-site request gate for cost-bearing and log endpoints. Feeds the
 * request to the pure, unit-tested `admitSameSiteRequest` and answers 403
 * itself when the request is refused. Returns true when it has already
 * responded (the caller returns); false when the handler should continue.
 * Refuses cross-site browser requests (foreign or opaque Origin, a
 * Sec-Fetch-Site other than same-origin/none, or reverse-proxy headers) while
 * keeping loopback non-browser tools and the HOST=0.0.0.0 LAN opt-in working.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean} True when a 403 was sent.
 */
export function admitSameSite(req, res) {
  // A loopback TLS reverse proxy is the documented public deployment shape.
  // Once the owner session has passed the public-access gate, its same-origin
  // requests may carry that proxy's forwarding headers; the gate is what makes
  // those headers trustworthy here. Without an authenticated session the
  // original proxy refusal stays in place.
  const authenticated = req[PUBLIC_ACCESS_AUTHENTICATED]?.enabled === true;
  const verdict = admitSameSiteRequest({
    hostHeader: req.headers?.host,
    protocol: authenticated
      ? forwardedProtocol(req)
      : req.socket?.encrypted
        ? 'https:'
        : 'http:',
    origin: req.headers?.origin,
    secFetchSite: req.headers?.['sec-fetch-site'],
    proxyHeaders: authenticated ? {} : req.headers || {},
  });
  if (verdict.ok) return false;
  res.statusCode = verdict.status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: verdict.error }));
  return true;
}

/**
 * Wrap a middleware handler so cross-site requests are refused with 403
 * before the handler runs. Loopback tools and same-origin browser requests
 * pass straight through.
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next?: Function) => unknown} handler
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next?: Function) => unknown}
 */
export function sameSiteGated(handler) {
  return (req, res, next) => {
    if (admitSameSite(req, res)) return undefined;
    return handler(req, res, next);
  };
}

/**
 * Proxy header values arrive client-controlled; read one only when it is a
 * single scheme token, never a comma-separated chain.
 * @param {import('node:http').IncomingMessage} req
 * @returns {'http:'|'https:'}
 */
function forwardedProtocol(req) {
  if (req.socket?.encrypted) return 'https:';
  const proto = String(req.headers?.['x-forwarded-proto'] || '')
    .trim()
    .toLowerCase();
  return proto === 'https' ? 'https:' : 'http:';
}

/**
 * Gate for a route the app's own page drives on a hosted origin.
 *
 * It is `sameSiteGated`, except that a request arriving through the reverse
 * proxy or tunnel the app itself is served behind is admitted on the browser's
 * `Sec-Fetch-Site: same-origin` testimony (a tunnel rewrites `Host`, so the
 * reached authority cannot be compared with `Origin`). A cross-site or
 * same-site page, an opaque or malformed origin, a `Referer` that contradicts
 * the `Origin`, and any proxied request without that testimony are refused with
 * 403 exactly as before. See `admitSelfOriginRequest`.
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next?: Function) => unknown} handler
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next?: Function) => unknown}
 */
export function selfOriginGated(handler) {
  return (req, res, next) => {
    if (admitSelfOrigin(req, res)) return undefined;
    return handler(req, res, next);
  };
}

/**
 * Boolean form of the self-origin rule, for a door that forwards the request
 * instead of handling it (the socle's proxy to the agents).
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean} True when a 403 was sent.
 */
export function admitSelfOrigin(req, res) {
  const authenticated = req[PUBLIC_ACCESS_AUTHENTICATED]?.enabled === true;
  const verdict = admitSelfOriginRequest({
    hostHeader: req.headers?.host,
    protocol: forwardedProtocol(req),
    origin: req.headers?.origin,
    referer: req.headers?.referer,
    secFetchSite: req.headers?.['sec-fetch-site'],
    proxyHeaders: req.headers || {},
    authenticated,
  });
  if (verdict.ok) return false;
  res.statusCode = verdict.status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: verdict.error }));
  return true;
}

/**
 * Cross-site gate for keyless routes the map needs in order to render
 * (`/api/terrain/heights`, `/api/overpass`). It refuses the same cross-site browser shapes as
 * `admitSameSite` (a `Sec-Fetch-Site` other than same-origin/none, a foreign
 * or opaque `Origin`) but does not refuse reverse-proxy forwarding headers:
 * those protect credentials and spend, which a keyless route has neither of,
 * and refusing them would break rendering for an instance served behind the
 * reverse proxy the README documents. A single `X-Forwarded-Proto` supplies
 * the scheme an `Origin` is compared against. That header cannot be attached
 * to a cross-site browser request without a CORS preflight this server never
 * answers, and `Sec-Fetch-Site` is still enforced regardless.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean} True when a 403 was sent.
 */
export function admitSameSiteKeyless(req, res) {
  const verdict = admitSameSiteRequest({
    hostHeader: req.headers?.host,
    protocol: forwardedProtocol(req),
    origin: req.headers?.origin,
    secFetchSite: req.headers?.['sec-fetch-site'],
    proxyHeaders: {},
  });
  if (verdict.ok) return false;
  res.statusCode = verdict.status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: verdict.error }));
  return true;
}

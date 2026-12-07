/**
 * Same-site request gate for the cost-bearing and log endpoints.
 *
 * The credential panel has its own stricter gate (`admitKeySetupRequest` in
 * keySetupCore.mjs): loopback socket + local Host + exact Origin + JSON
 * Content-Type. The endpoints behind this gate — `/api/realtime/token` (mints
 * an OpenAI Realtime token = spends money), `/api/openai/hud-summary` (OpenAI
 * spend), `/api/google/nearby-places` (Google spend),
 * `/api/realtime/debug-log` (appends to a local JSONL) and the quota-bearing
 * routes SECURITY.md lists with them — were previously ungated, so a hostile
 * web page open in the same browser could reach them cross-site: a `fetch`
 * carries a foreign `Origin`, and an `<img>`/navigation carries NO `Origin`
 * at all but does carry `Sec-Fetch-Site: cross-site`. The keyless map routes
 * (`/api/terrain/heights`, `/api/overpass`) reuse this core through
 * `admitSameSiteKeyless` with the forwarding-header refusal switched off.
 *
 * This module is the pure core that refuses those shapes while keeping the
 * documented `HOST=0.0.0.0` LAN opt-in and non-browser loopback tools (the two
 * repo QA harnesses POST the token endpoint from Node with no Origin) working.
 * It deliberately does NOT require a loopback remote address (that belongs only
 * to the credential panel), the presence of an `Origin`, or a JSON
 * Content-Type. It touches nothing but its arguments, so every refusal below is
 * pinned by a unit assertion.
 */
/**
 * Reverse-proxy / CDN forwarding headers. Their presence means the request did
 * not originate on this machine, whatever its socket says. This module owns
 * the list for every local gate (the credential panel and /mcp import
 * `hasProxySignals`), and has no imports so it can sit in any package boundary.
 */
export const PROXY_SIGNALS = Object.freeze([
  'forwarded',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'cf-ray',
]);

/**
 * Whether a request carries reverse-proxy or CDN forwarding headers. `headers`
 * is keyed by lower-case header name.
 */
export function hasProxySignals(headers = {}) {
  return PROXY_SIGNALS.some(
    (name) => String(headers[name] || '').trim() !== '',
  );
}

/**
 * Compute a request's own authority (an origin string) from its protocol and
 * Host header. Unlike the credential-panel gate's localhost-restricted
 * `localAuthority`, this returns whatever Host the request actually carries —
 * the LAN opt-in serves a non-loopback Host to LAN browsers, and a same-origin
 * fetch from such a page must still match. Malformed/missing input yields null.
 * @param {string} hostHeader e.g. `req.headers.host`
 * @param {string} protocol `http:` or `https:`
 * @returns {string|null}
 */
function requestAuthority(hostHeader, protocol) {
  const raw = String(hostHeader || '')
    .trim()
    .toLowerCase();
  const scheme = String(protocol || '').toLowerCase();
  if (!raw || !['http:', 'https:'].includes(scheme) || /[\s/?#@]/.test(raw))
    return null;
  try {
    return new URL(`${scheme}//${raw}`).origin;
  } catch {
    return null;
  }
}

/**
 * Decide whether a request to a cost-bearing/log endpoint is same-site enough
 * to admit. Pure: no I/O, no globals.
 *
 * Policy, in order:
 *  1. any reverse-proxy / CDN signal header present (PROXY_SIGNALS) → 403;
 *  2. `Sec-Fetch-Site` present and not `same-origin` / `none` → 403 (this is
 *     what blocks `<img src=...>` and cross-site navigation, which carry no
 *     Origin but do carry `Sec-Fetch-Site: cross-site`);
 *  3. `Origin` present must exactly equal the request's own authority computed
 *     from protocol + Host — the same exact-origin comparison the credential
 *     gate uses (no userinfo, no path/search/hash). The literal string `null`
 *     is an opaque origin (sandboxed iframe / `data:` URL) and is refused;
 *  4. otherwise ok. Non-browser loopback tools and the LAN opt-in (which may
 *     carry neither `Origin` nor `Sec-Fetch-Site`) pass here.
 *
 * @param {{hostHeader?: string, protocol?: string, origin?: string, secFetchSite?: string, proxyHeaders?: Record<string,string>}} req
 * @returns {{ok: true} | {ok: false, status: 403, error: string}}
 */
export function admitSameSiteRequest({
  hostHeader,
  protocol = 'http:',
  origin,
  secFetchSite,
  proxyHeaders = {},
} = {}) {
  // (1) A request carrying reverse-proxy / CDN forwarding headers did not
  // originate on this machine, whatever its socket says.
  if (hasProxySignals(proxyHeaders)) {
    return {
      ok: false,
      status: 403,
      error: 'Proxied requests are not accepted',
    };
  }
  // (2) The browser tells us when a request is cross-site. `none` is a typed
  // URL / bookmark; `same-origin` is the app itself. Anything else (cross-site,
  // same-site but cross-origin) is refused.
  const site = String(secFetchSite || '')
    .trim()
    .toLowerCase();
  if (site !== '' && site !== 'same-origin' && site !== 'none') {
    return {
      ok: false,
      status: 403,
      error: 'Cross-site requests are not accepted',
    };
  }
  // (3) If Origin is present it must exactly equal the request's own authority.
  if (origin !== undefined && origin !== null && origin !== '') {
    if (origin === 'null') {
      return {
        ok: false,
        status: 403,
        error: 'Opaque origins are not accepted',
      };
    }
    const authority = requestAuthority(hostHeader, protocol);
    let parsedOrigin;
    try {
      parsedOrigin = new URL(String(origin));
    } catch {
      return { ok: false, status: 403, error: 'Unrecognized Origin refused' };
    }
    const exactOrigin =
      parsedOrigin.username === '' &&
      parsedOrigin.password === '' &&
      parsedOrigin.pathname === '/' &&
      parsedOrigin.search === '' &&
      parsedOrigin.hash === '' &&
      parsedOrigin.origin === authority;
    if (!exactOrigin) {
      return {
        ok: false,
        status: 403,
        error: 'Cross-origin requests are not accepted',
      };
    }
  }
  return { ok: true };
}

/** The origin of an absolute http(s) URL, or null for anything else. */
function webOrigin(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * The app's own page, reached through the reverse proxy or hosted tunnel it is
 * served behind.
 *
 * Forwarding headers mean "this request did not start on this machine", which
 * `admitSameSiteRequest` refuses on purpose. A hosted deployment, however,
 * serves its own page through that proxy, so every action the page takes
 * carries those headers. A tunnel rewrites `Host` to the machine it forwards
 * to, so the authority the browser reached cannot be recovered from the request
 * — comparing `Origin` against `Host` would refuse the app's own calls.
 *
 * What remains is the browser's own testimony: `Sec-Fetch-Site: same-origin` is
 * set by the browser, and only for a request the page of that exact origin made.
 * A page on any other site cannot set it (it gets `cross-site`/`same-site`), and
 * a request with no `Sec-Fetch-Site` at all did not come from a page. So a
 * proxied request is admitted only when that testimony is present and any
 * `Origin`/`Referer` it carries is a real web origin and the two agree.
 *
 * Refused: cross-site and same-site-cross-origin pages, opaque `null` origins,
 * malformed or non-http origins, a `Referer` that contradicts the `Origin`, and
 * any proxied request without the same-origin testimony (non-browser tools).
 * Without forwarding headers the previous rule applies unchanged, and an
 * authenticated public-access session keeps the wider rule as well.
 *
 * @param {{hostHeader?: string, protocol?: string, origin?: string,
 *   referer?: string, secFetchSite?: string, proxyHeaders?: Record<string,string>,
 *   authenticated?: boolean}} req
 * @returns {{ok: true} | {ok: false, status: 403, error: string}}
 */
export function admitSelfOriginRequest({
  hostHeader,
  protocol = 'http:',
  origin,
  referer,
  secFetchSite,
  proxyHeaders = {},
  authenticated = false,
} = {}) {
  if (!hasProxySignals(proxyHeaders))
    return admitSameSiteRequest({
      hostHeader,
      protocol,
      origin,
      secFetchSite,
      proxyHeaders,
    });
  const site = String(secFetchSite || '')
    .trim()
    .toLowerCase();
  if (site !== 'same-origin') {
    // A session the public-access gate already authenticated keeps the wider
    // rule it had before; anyone else behind the proxy is refused.
    if (authenticated)
      return admitSameSiteRequest({
        hostHeader,
        protocol,
        origin,
        secFetchSite,
        proxyHeaders: {},
      });
    return {
      ok: false,
      status: 403,
      error: 'Proxied requests are not accepted',
    };
  }
  const stated =
    origin === undefined || origin === null ? null : webOrigin(origin);
  if (
    (origin !== undefined && origin !== null && !stated) ||
    (referer !== undefined && referer !== null && !webOrigin(referer))
  )
    return {
      ok: false,
      status: 403,
      error: 'Cross-origin requests are not accepted',
    };
  const page = webOrigin(referer);
  if (stated && page && page !== stated)
    return {
      ok: false,
      status: 403,
      error: 'Cross-origin requests are not accepted',
    };
  return { ok: true };
}

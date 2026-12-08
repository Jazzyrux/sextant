/**
 * What the site serving this bundle can really answer.
 *
 * The list is not written here. `/api/capabilities` publishes it, compiled at
 * deploy time from `server/site/capabilities.mjs`, so the browser and the worker
 * cannot disagree about which route is content and which one is off.
 *
 * A server that does not publish the document (no such route, or an empty
 * answer) implements everything: the guard lets every call through, which is
 * what the local development server wants.
 */
const CAPABILITIES_PATH = '/api/capabilities';

/** Thrown instead of a request to a route the public site does not expose. */
export class RouteDisabledError extends Error {
  constructor(path, reason) {
    super(reason || `Route désactivée : ${path}`);
    this.name = 'RouteDisabledError';
    this.path = path;
    this.reason = reason || null;
  }
}

/** path → entry, filled once from the published document. */
const entries = new Map();
let pending = null;

function normalize(path) {
  const clean = String(path || '')
    .split(/[?#]/, 1)[0]
    .replace(/\/+$/, '');
  return clean || '/';
}

/** The same-origin `/api` path of a fetch argument, or null. */
export function apiPathOf(input) {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input?.url;
  if (typeof raw !== 'string') return null;
  let pathname;
  try {
    const base =
      typeof globalThis.location?.origin === 'string'
        ? globalThis.location.origin
        : 'http://localhost';
    const url = new URL(raw, base);
    if (url.origin !== new URL(base).origin) return null;
    pathname = url.pathname;
  } catch {
    return null;
  }
  return /^\/api(?:\/|$)/i.test(pathname) ? normalize(pathname) : null;
}

/**
 * Load the published document once. Never throws: a server without it means
 * "everything is available".
 */
export function ensureSiteRoutes(
  fetchImpl = (...args) => globalThis.fetch(...args),
) {
  if (pending) return pending;
  pending = (async () => {
    try {
      const response = await fetchImpl(CAPABILITIES_PATH, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return entries;
      const body = await response.json().catch(() => null);
      for (const route of body?.routes || [])
        if (route?.path) entries.set(route.path, route);
    } catch {
      // Offline, or a server that predates the document: nothing is refused.
    }
    return entries;
  })();
  return pending;
}

/** The entry that governs `path`: exact match first, then a trailing `*`. */
export function routeEntry(path) {
  const clean = normalize(path);
  if (entries.has(clean)) return entries.get(clean);
  for (const [pattern, entry] of entries)
    if (pattern.endsWith('*') && clean.startsWith(pattern.slice(0, -1)))
      return entry;
  return null;
}

/** True when the published site said this route is off. */
export function routeDisabled(path) {
  return routeEntry(path)?.state === 'disabled';
}

/** The readable reason the deployment gave, in the reader's language. */
export function routeReason(path) {
  const entry = routeEntry(path);
  if (!entry || entry.state !== 'disabled') return null;
  const french = String(globalThis.document?.documentElement?.lang || '')
    .toLowerCase()
    .startsWith('fr');
  return (french ? entry.reason : entry.reasonEn || entry.reason) || null;
}

/**
 * Refuse a disabled call before it leaves the browser, so the console carries
 * no failed request and a panel can render the reason instead.
 */
export function installApiGuard(target = globalThis) {
  const original = target.fetch;
  if (typeof original !== 'function' || original.__siteGuarded) return;
  const guarded = async (input, init) => {
    const path = apiPathOf(input);
    if (path) {
      await ensureSiteRoutes(original);
      if (routeDisabled(path))
        throw new RouteDisabledError(path, routeReason(path));
    }
    return original(input, init);
  };
  guarded.__siteGuarded = true;
  target.fetch = guarded;
}

/** Test seam: forget the loaded document. */
export function resetSiteRoutes() {
  entries.clear();
  pending = null;
}

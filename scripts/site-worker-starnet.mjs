import baseWorker from './site-worker.mjs';

/**
 * Public Worker entrypoint for the ATLAS site.
 *
 * StarNet's read routes (`/api/starnet/*`) and the existing agent prefixes
 * (`/api/macro`, `/api/businesses`, `/api/intel`, `/api/platform`,
 * `/api/admin/connections`) must be reachable from the published origin, not
 * only from the local socle. They are relayed to the private service binding
 * `ATLAS_SERVICE`, the same way `/api/atlas/*` and `/api/starnet/mandate`
 * already are. Without the binding the answer is an explicit 503 naming the
 * service, never a static asset fallback that would look like an empty answer.
 */

export const STARNET_PUBLIC_PREFIXES = Object.freeze([
  '/api/starnet',
  '/api/macro',
  '/api/businesses',
  '/api/intel',
  '/api/platform',
  '/api/admin/connections',
]);

const BASE_OWNED_PATHS = new Set(['/api/starnet/mandate']);

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function matchesPublicPrefix(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isStarnetPublicRoute(pathname) {
  if (BASE_OWNED_PATHS.has(pathname)) return false;
  return STARNET_PUBLIC_PREFIXES.some((prefix) =>
    matchesPublicPrefix(pathname, prefix),
  );
}

export async function relayStarnet(request, env) {
  if (!env.ATLAS_SERVICE?.fetch)
    return json(503, {
      error: 'StarNet est indisponible : le service ATLAS_SERVICE n’est pas relié.',
      code: 'STARNET_UNAVAILABLE',
      service: 'starnet',
    });
  const headers = new Headers();
  for (const key of ['authorization', 'content-type', 'accept'])
    if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  return env.ATLAS_SERVICE.fetch(
    new Request(request, { headers, redirect: 'manual' }),
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isStarnetPublicRoute(url.pathname))
      return baseWorker.fetch(request, env);
    return relayStarnet(request, env);
  },
};

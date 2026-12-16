import baseWorker from './site-worker.mjs';
import { createAtlasService } from './atlas-service.mjs';

/**
 * Public Worker entrypoint for the ATLAS site.
 *
 * StarNet's read routes (`/api/starnet/*`) and the existing agent prefixes
 * (`/api/macro`, `/api/businesses`, `/api/intel`, `/api/platform`,
 * `/api/admin/connections`) must be reachable from the published origin, not
 * only from the local socle. They are relayed to the `ATLAS_SERVICE` binding:
 * an injected Cloudflare service binding when one is provided, otherwise the
 * Worker's embedded StarNet service (`atlas-service.mjs`) served from the real
 * snapshots in `data/starnet/`. Without either the answer is an explicit 503
 * naming the service, never a static asset fallback that would look like an
 * empty answer.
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

export function resolveAtlasService(env) {
  if (env?.ATLAS_SERVICE?.fetch) return env.ATLAS_SERVICE;
  if (env?.ASSETS?.fetch) return createAtlasService(env);
  return null;
}

export async function relayStarnet(request, env) {
  const service = resolveAtlasService(env);
  if (!service?.fetch)
    return json(503, {
      error: 'StarNet est indisponible : le service ATLAS_SERVICE n’est pas relié.',
      code: 'STARNET_UNAVAILABLE',
      service: 'starnet',
    });
  const headers = new Headers();
  for (const key of ['authorization', 'content-type', 'accept'])
    if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  return service.fetch(new Request(request, { headers, redirect: 'manual' }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isStarnetPublicRoute(url.pathname))
      return baseWorker.fetch(request, env);
    return relayStarnet(request, env);
  },
};

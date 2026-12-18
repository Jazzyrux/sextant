import baseWorker, { releaseUrl } from './site-worker.mjs';
import { createAtlasService } from './atlas-service.mjs';
import { liveProxy } from './atlas-live-proxy.mjs';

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
const CATALOGUE_ASSET_ROUTE = '/api/catalogue/asset';
const CKAN_MANIFEST_PATH = '/Jazzyrux/sextant/releases/download/ckan-catalogue/ckan.json';
const CKAN_RELEASE_BASE = 'https://github.com/Jazzyrux/sextant/releases/download/ckan-catalogue/';


function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function catalogueAsset(request, env, url) {
  const cible = releaseUrl(url.searchParams.get('url'));
  if (!cible) return json(400, { ok: false, reason: 'URL de Release refusée' });
  let erreur = null;
  const amont = await fetch(cible, {
    headers: { Accept: 'application/octet-stream' },
    redirect: 'follow',
  }).catch((error) => {
    erreur = String(error?.message || error);
    return null;
  });
  // GitHub limite parfois en 429 l'IP partagée du Worker. Pour le manifeste du
  // catalogue, on répond 200 avec le manifeste local : aucune erreur réseau
  // côté navigateur, et les comptes du catalogue restent justes.
  if (cible.pathname === CKAN_MANIFEST_PATH && amont?.status === 429) {
    const local = env?.ASSETS?.fetch
      ? await env.ASSETS.fetch(new Request(new URL('/data/catalogue/ckan.json', request.url))).catch(() => null)
      : null;
    if (local?.ok && /json/.test(local.headers.get('Content-Type') || '')) {
      const data = await local.json().catch(() => null);
      if (data && Array.isArray(data.layers)) {
        for (const layer of data.layers) {
          for (const part of layer.parts || []) {
            if (!part.url && part.name) part.url = CKAN_RELEASE_BASE + part.name;
          }
        }
        return json(200, data);
      }
    }
    return json(200, { ok: false, reason: 'Release temporairement limitée (429)', status: 429, erreur: null });
  }
  if (url.pathname === CATALOGUE_ASSET_ROUTE && amont?.status === 429)
    return json(200, { ok: false, reason: 'Release temporairement limitée (429)', status: 429, erreur: null });
  if (!amont?.ok || !amont.body)
    return json(502, { ok: false, reason: 'Release illisible', status: amont?.status ?? null, erreur });
  return new Response(request.method === 'HEAD' ? null : amont.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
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

async function executerRequete(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === CATALOGUE_ASSET_ROUTE) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
    return catalogueAsset(request, env, url);
  }
  const live = await liveProxy(request, env, url);
  if (live) return live;
  if (!isStarnetPublicRoute(url.pathname))
    return baseWorker.fetch(request, env, ctx);
  return relayStarnet(request, env);
}

async function handleRequest(request, env, ctx) {
  try {
    return await executerRequete(request, env, ctx);
  } catch (error) {
    const raison = String(error?.message || error || 'Erreur interne Worker').slice(0, 240);
    return new Response(JSON.stringify({
      ok: false,
      code: 'WORKER_ERROR',
      error: `Erreur interne Worker : ${raison}`,
      blocked: {
        code: 'worker_error',
        source: 'worker',
        raison,
        chiffres: { exceptionNonRattrapee: 1 },
      },
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}

// Entrée nommée exposée par le runtime comme binding automatique
// (`ctx.exports.AtlasSiteLoopback`). Le handler par défaut n'est pas exposé
// dans `ctx.exports` : cette entrée donne au Worker une invocation distincte
// réelle quand la simulation par tranches appelle son binding de service.
export const AtlasSiteLoopback = {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};

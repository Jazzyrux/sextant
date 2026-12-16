/**
 * Service StarNet public du Worker.
 *
 * Freebuff Sites ne permet pas de déclarer un binding service Cloudflare vers
 * le processus Node StarNet. Le Worker embarque donc le binding `ATLAS_SERVICE`
 * au même contrat `fetch(request)` et sert les lectures réelles capturées par
 * `scripts/starnet-public-snapshot.mjs` depuis les assets `data/starnet/`.
 * Aucune route n’est inventée : un chemin absent répond 404 comme StarNet.
 */

const ROUTES = new Map([
  ['/api/starnet/map', '/data/starnet/map.json'],
  ['/api/starnet/offices', '/data/starnet/offices.json'],
  ['/api/starnet/api/intel/summary', '/data/starnet/intel-summary.json'],
  ['/api/starnet/api/platform/summary', '/data/starnet/platform-summary.json'],
  ['/api/intel/summary', '/data/starnet/intel-summary.json'],
  ['/api/platform/summary', '/data/starnet/platform-summary.json'],
]);

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function fail(status, body) {
  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * @param {{ ASSETS: { fetch(request: Request): Promise<Response> } }} env
 * @returns {{ fetch(request: Request): Promise<Response> }}
 */
export function createAtlasService(env) {
  return {
    async fetch(request) {
      const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
      const asset = ROUTES.get(path);
      if (!asset) return fail(404, { error: 'Unknown StarNet route' });
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return fail(405, { error: 'Lecture uniquement' });
      const response = await env.ASSETS.fetch(new Request(`https://atlas.local${asset}`));
      if (!response.ok)
        return fail(503, {
          error: 'StarNet est indisponible : la capture réelle du service est absente.',
          code: 'STARNET_UNAVAILABLE',
          service: 'starnet',
          path,
        });
      const body = await response.text();
      return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
    },
  };
}

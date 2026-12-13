import { Readable } from 'node:stream';

/**
 * Le relais des morceaux cadastraux (Release GitHub), même origine.
 *
 * GitHub sert les assets de Release sans en-tête CORS : un navigateur ne peut
 * pas lire les octets d'une autre origine. Le serveur du site, lui, n'est pas
 * soumis au CORS. Cette route lit l'URL de Release demandée, vérifie qu'elle
 * appartient bien au dépôt et au chemin `releases/download/`, et renvoie le
 * corps tel quel. Rien n'est mis en cache sur disque.
 */
const ROUTE = '/api/cadastre/asset';
const HOTE = 'github.com';
const CHEMIN = /^\/Jazzyrux\/sextant\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.json$/;

/** L'URL de Release acceptée, ou `null`. */
export function releaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== HOTE) return null;
  if (!CHEMIN.test(url.pathname)) return null;
  if (url.search || url.hash) return null;
  return url;
}

export function cadastreAssetsPlugin({ fetchImpl = (...args) => fetch(...args) } = {}) {
  const middleware = async (request, response, next) => {
    const url = new URL(String(request.url || '/'), 'http://relais');
    if (url.pathname !== ROUTE) {
      next();
      return;
    }
    const cible = releaseUrl(url.searchParams.get('url'));
    if (!cible) {
      response.statusCode = 400;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ ok: false, reason: 'URL de Release refusée' }));
      return;
    }
    try {
      const amont = await fetchImpl(cible, { headers: { Accept: 'application/octet-stream' } });
      if (!amont.ok || !amont.body) {
        response.statusCode = 502;
        response.end(`Release HTTP ${amont.status}`);
        return;
      }
      response.statusCode = 200;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      const taille = amont.headers.get('content-length');
      if (taille) response.setHeader('Content-Length', taille);
      Readable.fromWeb(amont.body).pipe(response);
    } catch (error) {
      response.statusCode = 502;
      response.end(`Release illisible : ${String(error?.message || error).slice(0, 200)}`);
    }
  };
  return {
    name: 'cadastre-assets',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

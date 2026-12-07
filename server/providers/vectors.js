import { readRequestBodyCapped } from './common/request.js';
import { sameSiteGated } from './common/same-site.js';
import { closeVectorService, vectorService } from '../vectors/index.js';

/**
 * `/api/vectors/*` — encrypted local vector storage.
 *
 * Reads are cheap and expose no key. Writes and searches pass through the same
 * same-site gate as the other local work endpoints; a hosted OpenAI embedding
 * provider spends a real key, and the default hash provider is offline.
 */

const MAX_BODY_BYTES = 256 * 1024;

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function jsonBody(req, res) {
  try {
    return JSON.parse(
      (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() || '{}',
    );
  } catch (error) {
    sendJson(res, error?.code === 'BODY_TOO_LARGE' ? 413 : 400, {
      error:
        error?.code === 'BODY_TOO_LARGE'
          ? 'Corps de requête trop grand.'
          : 'JSON invalide.',
    });
    return null;
  }
}

function fail(res, error) {
  return sendJson(res, error?.status || 400, {
    error: String(error?.message || error).slice(0, 300),
    code: error?.code || null,
  });
}

/** @returns {import('vite').Plugin} */
export function vectorsProxy() {
  const install = (server) => {
    server.httpServer?.once('close', closeVectorService);
    server.middlewares.use('/api/vectors', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      try {
        if (req.method === 'GET' && route === '/status')
          return sendJson(res, 200, vectorService().status());

        if (req.method === 'POST' && route === '/index') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            try {
              const document = await vectorService().indexDocument(body);
              return sendJson(res, 201, { document });
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/search') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            try {
              return sendJson(res, 200, await vectorService().search(body));
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        return next();
      } catch (error) {
        return fail(res, error);
      }
    });
  };
  return {
    name: 'vectors-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

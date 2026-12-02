import { readRequestBodyCapped } from '../../../server/providers/common/request.js';
import { sameSiteGated } from '../../../server/providers/common/same-site.js';
import { platform } from '../platform/index.js';

/**
 * `/api/platform/*` — the extension catalog, live connector health, skill
 * execution and the "demandes d'ajouts" queue.
 *
 * Read routes describe what exists; the two write families (skill execution and
 * requests) go through the same-site gate like every other local endpoint that
 * does work on the owner's behalf.
 */

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function jsonBody(req, res) {
  try {
    const text = (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString();
    return JSON.parse(text || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return null;
  }
}

/**
 * @returns {import('vite').Plugin}
 */
export function platformProxy() {
  const install = (server) => {
    server.middlewares.use('/api/platform', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      const segments = route.split('/').filter(Boolean);
      try {
        await platform().ready();

        if (req.method === 'GET' && route === '/catalog')
          return sendJson(
            res,
            200,
            platform().catalog({ kind: url.searchParams.get('kind') }),
          );

        if (req.method === 'GET' && route === '/connectors')
          return sendJson(res, 200, {
            connectors: await platform().connectors({
              refresh: url.searchParams.get('refresh') === '1',
            }),
          });

        if (req.method === 'GET' && route === '/requests')
          return sendJson(res, 200, {
            requests: platform().requests.list({
              status: url.searchParams.get('status'),
              kind: url.searchParams.get('kind'),
              limit: Number(url.searchParams.get('limit')) || 50,
            }),
            stats: platform().requests.stats(),
            kinds: platform().requestKinds,
            statuses: platform().requestStatuses,
          });

        if (req.method === 'POST' && route === '/requests') {
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            try {
              const created = platform().requests.create({
                kind: body.kind,
                title: body.title,
                detail: body.detail,
                requester: body.requester,
                useCase: body.useCase,
              });
              return sendJson(response, 201, { request: created });
            } catch (error) {
              return sendJson(response, 400, {
                error: error.message,
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (
          req.method === 'POST' &&
          segments.length === 3 &&
          segments[0] === 'requests' &&
          segments[2] === 'vote'
        ) {
          return sameSiteGated(async (_req, response) => {
            const updated = platform().requests.vote(segments[1]);
            if (!updated)
              return sendJson(response, 404, { error: 'Unknown request' });
            return sendJson(response, 200, { request: updated });
          })(req, res);
        }

        if (
          req.method === 'POST' &&
          segments.length === 3 &&
          segments[0] === 'requests' &&
          segments[2] === 'status'
        ) {
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            try {
              const updated = platform().requests.transition(
                segments[1],
                body.status,
                body.note,
              );
              if (!updated)
                return sendJson(response, 404, { error: 'Unknown request' });
              return sendJson(response, 200, { request: updated });
            } catch (error) {
              return sendJson(response, 409, {
                error: error.message,
                code: error.code || null,
                from: error.from,
                to: error.to,
              });
            }
          })(req, res);
        }

        if (
          req.method === 'POST' &&
          segments[0] === 'skills' &&
          segments.length === 2
        ) {
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            try {
              const outcome = await platform().runSkill(
                segments[1],
                body.input || {},
              );
              return sendJson(response, 200, outcome);
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: error.message,
                code: error.code || null,
                missing: error.missing || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'GET' && route === '/summary') {
          const catalog = platform().catalog();
          return sendJson(res, 200, {
            counts: catalog.kinds,
            plugins: catalog.plugins,
            requests: platform().requests.stats(),
            connectors: (await platform().connectors()).map((entry) => ({
              id: entry.id,
              status: entry.status,
              health: entry.health?.ok ?? null,
            })),
          });
        }

        return next();
      } catch (error) {
        return sendJson(res, 500, {
          error: 'Platform request failed',
          detail: String(error?.message || error).slice(0, 300),
        });
      }
    });
  };
  return {
    name: 'platform-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

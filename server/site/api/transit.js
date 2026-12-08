// Transit (/api/transit/*) on the published Worker.
//
// The Node server does not implement these routes itself either: it hands them
// to `createTransitService` (src/sources/transitService.js), the reusable
// request service the browser bundle already carries. That service speaks
// `Request`-in / `Response`-out and imports nothing from Node, so the Worker
// runs the exact same code: same feed registry, same freshness windows, same
// admission limiter, same cooldown ladder, same JSON shape.
//
// What the Worker cannot do is survive a restart: the service keeps its
// snapshots in memory per isolate, so a cold isolate asks the operator again.
// That is a cache miss, not a different answer.
import { createTransitService } from '../../../src/sources/transitService.js';

/** The path prefix this module answers. */
export const PREFIX = '/api/transit';

/** The routes this module serves, for the capabilities table. */
export const routes = Object.freeze([`${PREFIX}/*`]);

let service = null;

/** One service per isolate, built on first use. */
function transit() {
  service ||= createTransitService();
  return service;
}

/**
 * Answer a transit request, or null when the path is not one of ours.
 * @param {Request} request
 * @param {URL} url
 * @returns {Promise<Response|null>}
 */
export async function handle(request, url) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  try {
    // The service parses `${PREFIX}${rest}` itself; hand it the worker origin
    // so its URL construction is the same one the dev server produces.
    return await transit().handle({
      url: `http://worker${url.pathname}${url.search}`,
      method: request.method,
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Transit provider error' }), {
      status: 502,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
}

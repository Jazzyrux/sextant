// Rail (/api/rail/*) on the published Worker.
//
// As with transit, the Node server delegates to `createRailService`
// (src/sources/railService.js): the reusable service the browser bundle
// carries, `Request`-in / `Response`-out, no Node imports. The Worker runs that
// service unchanged — same registry, freshness windows, admission limiter and
// JSON shape.
//
// One difference is stated rather than hidden: the schedule and path packs are
// files `scripts/build-rail-paths.mjs` writes next to the Node server, and a
// static origin has no such directory. No pack reader is supplied, so the
// service reports every pack as absent: feeds that need a timetable are left
// out of the catalog instead of being answered with trains this origin cannot
// name, and `/paths`/`/schedule` answer "not built" as the service would on a
// server that never ran the builder.
import { createRailService } from '../../../src/sources/railService.js';

/** The path prefix this module answers. */
export const PREFIX = '/api/rail';

/** The routes this module serves, for the capabilities table. */
export const routes = Object.freeze([`${PREFIX}/*`]);

let service = null;

/** One service per isolate, built on first use. */
function rail() {
  service ||= createRailService();
  return service;
}

/**
 * Answer a rail request, or null when the path is not one of ours.
 * @param {Request} request
 * @param {URL} url
 * @returns {Promise<Response|null>}
 */
export async function handle(request, url) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  try {
    return await rail().handle({
      url: `http://worker${url.pathname}${url.search}`,
      method: request.method,
      headers: request.headers,
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Rail provider error' }), {
      status: 502,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
}

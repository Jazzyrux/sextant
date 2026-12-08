import { strictFetch } from './fetch.js';
// News (/api/news/hotspots, /feed, /outline) on the published Worker.
//
// The routes are the ones `src/layers/news/source.js` sends, admitted with the
// same `newsQueryAllowed` rule the Node server applies, so a path or a value
// the front never produces is refused here too.
//
// The answers come from the same engine the Node server uses without a news
// origin: `createKeyedNews` (server/providers/news/keyed.js) — Conflicts from
// GDELT's public event exports, Local from World News API when its key is set.
// It is loaded on demand: that module reaches for the Natural Earth packs and
// inflates GDELT's zipped exports, and a Worker isolate that cannot provide
// them must fail this section alone, never the whole API. When the engine
// cannot run here the section answers 502 `news_unavailable`; it never invents
// hotspots or reports to fill the panel.
//
// Two Workerd differences had to be bridged, both in this file's scope and in
// the shims, none of them in the server engine:
// - the GDELT readers ask for `redirect: 'error'`, which Workerd rejects
//   outright, so every read threw before the network; `workerFetch` below maps
//   it to `manual` and turns a 3xx back into the failure `error` meant;
// - `inflateRaw` is called as `(buffer, { maxOutputLength }, callback)`, and a
//   shim that treated the options object as the callback left the promise
//   unsettled (the export hung until the isolate gave up).
import { newsQueryAllowed } from '../../../src/layers/news/source.js';

/** The path prefix this module answers. */
export const PREFIX = '/api/news';

/** The three read routes, as the client declares them. */
export const routes = Object.freeze([
  `${PREFIX}/hotspots`,
  `${PREFIX}/feed`,
  `${PREFIX}/outline`,
]);

const JSON_NO_STORE = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
});

function json(status, body, headers = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { ...JSON_NO_STORE, ...headers },
  });
}

/** The engine the routes answer with, built once per isolate. */
let engine = null;

/**
 * `workerFetch` — the one adaptation the news graph needs.
 *
 * The GDELT readers ask for `redirect: 'error'`, which Workerd refuses
 * outright ("Invalid redirect value… use 'manual' and check the status
 * code"), so every read threw before reaching the network. `manual` gives the
 * same intent: a redirect is not followed, and it is surfaced as the failure
 * `error` meant.
 */
export function workerFetch(input, init = {}) {
  const strict = init?.redirect === 'error';
  return globalThis
    .fetch(input, strict ? { ...init, redirect: 'manual' } : init)
    .then((response) => {
      if (strict && response.status >= 300 && response.status < 400)
        throw new TypeError('redirects are not followed');
      return response;
    });
}

async function defaultEngine() {
  if (engine) return engine;
  const { createKeyedNews } = await import('../../providers/news/keyed.js');
  engine = createKeyedNews({
    // No keys are configured on a static origin; the engine answers its own
    // "no key" states for the sections that need one, and reads GDELT for the
    // one that does not.
    env: () => ({}),
    fetchImpl: workerFetch,
    log: () => {},
    // A Worker timer has no `unref`: keep the read scheduled, just not held
    // against the response.
    later: (run, ms) => {
      setTimeout(run, ms);
    },
  });
  return engine;
}

/**
 * Build a handler around an engine, so the HTTP contract can be tested without
 * touching GDELT. The default handler uses `createKeyedNews`.
 * @param {{answer: (path: string, params: URLSearchParams) =>
 *   Promise<{status: number, body: object|string}>}} [options]
 */
export function createNewsHandler({ engine: injected } = {}) {
  return async function newsHandle(request, url) {
    if (!routes.includes(url.pathname)) return null;
    if (request.method !== 'GET')
      return json(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    if (!newsQueryAllowed(url))
      return json(400, { error: 'invalid_news_request' });
    let resolved;
    try {
      resolved = injected || (await defaultEngine());
    } catch (failure) {
      return json(502, {
        error: 'news_unavailable',
        reason: String(failure?.message || failure),
      });
    }
    try {
      // The engine's routes are the ones under the mount (`/hotspots`), as
      // the Node proxy passes them.
      const { status, body } = await resolved.answer(
        url.pathname.slice(PREFIX.length),
        url.searchParams,
      );
      return json(status, body);
    } catch (failure) {
      return json(502, {
        error: 'news_unavailable',
        reason: String(failure?.message || failure),
      });
    }
  };
}

/** The handler the Worker mounts. */
export const handle = createNewsHandler();

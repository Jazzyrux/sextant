// A `fetch` for the live catalogue that survives a browser's CORS rules.
//
// The live layers read upstreams directly, and about a third of them send no
// `Access-Control-Allow-Origin` — the layer then reports a network failure for
// a feed that is public and answering. The published Worker owns
// `/api/live/fetch`, which relays a target only when the published catalogue
// names it; the desktop edition has no such route and keeps calling the
// upstream itself. The first refusal decides for the session: one 404 and every
// later call goes straight out, so a Node edition pays a single extra request.
export const LIVE_PROXY_PATH = '/api/live/fetch';

/**
 * @param {{fetchImpl?: Function, proxyPath?: string}} options
 * @returns {(input: RequestInfo | string, init?: RequestInit) => Promise<Response>}
 */
export function createLiveFetch({
  fetchImpl = (...args) => fetch(...args),
  proxyPath = LIVE_PROXY_PATH,
} = {}) {
  // null = not decided yet, true = the proxy answers, false = go direct.
  let proxied = null;

  return async function liveFetch(input, init = {}) {
    const target = typeof input === 'string' ? input : input?.url;
    if (!target || !/^https?:\/\//i.test(String(target)))
      return fetchImpl(input, init);
    if (proxied === false) return fetchImpl(target, init);

    const headers = new Headers(init.headers || {});
    const relay = `${proxyPath}?url=${encodeURIComponent(String(target))}`;
    let response;
    try {
      response = await fetchImpl(relay, {
        signal: init.signal,
        headers: { accept: headers.get('accept') || '*/*' },
      });
    } catch (error) {
      if (proxied === true) throw error;
      proxied = false;
      return fetchImpl(target, init);
    }
    if (response.status === 404 || response.status === 501) {
      proxied = false;
      try {
        await response.body?.cancel?.();
      } catch {
        // A body already consumed by the runtime is not an error here.
      }
      return fetchImpl(target, init);
    }
    proxied = true;
    return response;
  };
}

export default createLiveFetch;

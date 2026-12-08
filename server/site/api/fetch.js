// `fetch` for the published Worker.
//
// Workerd refuses `redirect: 'error'` outright — it only accepts `follow` or
// `manual` — so a provider written for Node fails before touching the network.
// This keeps the intent: a redirect is never followed, and it surfaces as the
// same failure the caller expects.
export async function strictFetch(input, init = {}) {
  const strict = init.redirect === 'error';
  const response = await fetch(
    input,
    strict ? { ...init, redirect: 'manual' } : init,
  );
  if (strict && response.status >= 300 && response.status < 400) {
    void response.body?.cancel?.().catch(() => {});
    throw new TypeError('redirects are not followed');
  }
  return response;
}

export default strictFetch;

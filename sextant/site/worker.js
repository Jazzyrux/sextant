/**
 * Static host for the commercial site.
 *
 * The page is prebuilt from the same plan table the product enforces
 * (`npm run site:build`), so there is nothing to render at request time: the
 * Worker serves the assets and answers a health probe. No secret, no API call,
 * no user data ever touches this origin.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return new Response(
        JSON.stringify({ ok: true, site: 'sextant-marketing' }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      );
    return env.ASSETS.fetch(request);
  },
};

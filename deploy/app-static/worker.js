/**
 * Static-only host for the Sextant front end.
 *
 * The real product is one Node process: the Vite dev server also carries every
 * `/api/*` route (feeds, providers, geocoding, business data). A static host can
 * serve the built client, so the globe, the panels, the styles and the phone
 * shell load, but no API route exists here. Those paths answer a JSON 503 that
 * names the reason instead of falling back to `index.html`, so a failing layer
 * reports "no server" rather than a parse error.
 */
const NO_SERVER = JSON.stringify({
  error: 'This deployment serves the client only; /api routes need the Node server.',
  code: 'NO_SERVER',
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return new Response(
        JSON.stringify({ ok: true, site: 'sextant-app-static' }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      );
    if (url.pathname === '/api' || url.pathname.startsWith('/api/'))
      return new Response(NO_SERVER, {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    return env.ASSETS.fetch(request);
  },
};

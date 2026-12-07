// Stable public front door for Sextant.
//
// This used to be a redirect to a temporary localhost.run/pinggy tunnel; when
// the tunnel's SSH connection was recreated its URL changed (or died), and the
// published site answered 307 to a host that no longer resolved. The page is
// now static: it opens the two surfaces that are actually public (the dungeon
// showroom and the commercial site) and explains what is not hosted.
//
// No tunnel URL, no API call, no secret lives here.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return new Response(JSON.stringify({ ok: true, site: 'sextant-demo' }), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      });
    return env.ASSETS.fetch(request);
  },
};

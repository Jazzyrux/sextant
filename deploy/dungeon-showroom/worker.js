/**
 * Static host for the faction dungeon showroom.
 *
 * The page is the same canvas engine the app uses (`src/ui/factionDungeon.js`,
 * copied at build time) fed by one snapshot of `/api/businesses/factions`.
 * There is nothing to render at request time: the Worker serves assets and
 * answers a health probe. No secret, no API call, no user data.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return new Response(
        JSON.stringify({ ok: true, site: 'sextant-dungeon' }),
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

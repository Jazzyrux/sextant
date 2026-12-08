/**
 * The one place that decides what the published site answers.
 *
 * A route is either `content` — its payload is generated at deploy time from
 * the same module the Node server reads, so a published value cannot drift from
 * the local one — or `disabled` — it needs a secret, a session or a running
 * process, so the public front does not call it at all and shows the reason
 * instead of a failing request.
 *
 * `scripts/stage-site.mjs` compiles this table into the worker and publishes it
 * at `/api/capabilities`; `src/tools/siteRoutes.js` reads that document and
 * refuses a disabled call before it leaves the browser. Nothing else decides:
 * a new route is classified here, once, or it falls under the wildcard.
 *
 * `proxy` is the third state: the published Worker runs a native handler for
 * the route (see `server/site/api/`), so the edition really answers it and the
 * document says enabled. The list is `SERVED_ROUTES`, the same one the Worker
 * dispatches, and a test keeps the two identical.
 */

import { SERVED_ROUTES } from './api/served.js';

/** Why a route cannot exist on a static origin, in both site languages. */
const SERVER_ONLY = Object.freeze({
  tilesToken: {
    fr: 'Jeton de tuiles Google renouvelé côté serveur : il demande GOOGLE_MAPS_API_KEY et un processus vivant.',
    en: 'Google tiles token renewed on the server: it needs GOOGLE_MAPS_API_KEY and a running process.',
  },
  debugLog: {
    fr: "Journal de diagnostic de la voix : il s'écrit dans le dossier du serveur, absent d'un hébergement statique.",
    en: 'Voice diagnostics log: it writes into the server directory, which a static host does not have.',
  },
  admin: {
    fr: 'Console de connexions du propriétaire : elle chiffre et stocke des identifiants, elle reste sur le serveur.',
    en: "Owner's connections console: it encrypts and stores credentials, so it stays on the server.",
  },
  places: {
    fr: "Recherche de lieux Google, facturée à la requête : l'édition publique n'a pas de clé.",
    en: 'Google place search, billed per request: the public edition carries no key.',
  },
  default: {
    fr: "Cette route lit l'état des agents Sextant, qui vit dans un processus local.",
    en: 'This route reads the state of the Sextant agents, which lives in a local process.',
  },
});

/**
 * `public: 'content'` names the payload `scripts/stage-site.mjs` must build and
 * the module it comes from; `public: 'disabled'` must carry the reason. The
 * wildcard is last: it catches every route nobody classified.
 */
export const SITE_ROUTES = Object.freeze([
  {
    path: '/api/billing/plans',
    public: 'content',
    payload: 'plans',
    source: 'server/billing/plans.js',
  },
  {
    path: '/api/businesses/factions',
    public: 'content',
    payload: 'factions',
    source: 'services/starnet/providers/businesses.js',
  },
  {
    path: '/api/openai/hud-summary/status',
    public: 'content',
    payload: 'hudStatus',
    source: 'server/providers/openai/hud-summary.js',
  },
  {
    path: '/api/google/tiles-token',
    public: 'disabled',
    reason: SERVER_ONLY.tilesToken,
  },
  {
    path: '/api/realtime/debug-log',
    public: 'disabled',
    reason: SERVER_ONLY.debugLog,
  },
  {
    path: '/api/admin/connections',
    public: 'disabled',
    reason: SERVER_ONLY.admin,
  },
  {
    path: '/api/admin/connections/*',
    public: 'disabled',
    reason: SERVER_ONLY.admin,
  },
  {
    path: '/api/google/nearby-places',
    public: 'disabled',
    reason: SERVER_ONLY.places,
  },
  // Served by a native Worker handler: the published edition runs the proxy
  // itself, so these are enabled for the front, not merely promised.
  ...SERVED_ROUTES.map((path) => ({ path, public: 'proxy' })),
  { path: '/api/*', public: 'disabled', reason: SERVER_ONLY.default },
]);

/** Where the front reads the split. */
export const CAPABILITIES_PATH = '/api/capabilities';

/** The routes the deployment must build content for. */
export function contentRoutes() {
  return SITE_ROUTES.filter((route) => route.public === 'content');
}

/**
 * The document the front reads. The local server implements every route it
 * publishes, so it reports them all enabled; the published site reports the
 * content ones enabled and the rest disabled with their reason.
 */
export function capabilitiesDocument({ local = false } = {}) {
  return {
    version: 1,
    edition: local ? 'local' : 'public',
    routes: SITE_ROUTES.map((route) =>
      local || route.public !== 'disabled'
        ? { path: route.path, state: 'enabled' }
        : {
            path: route.path,
            state: 'disabled',
            reason: route.reason.fr,
            reasonEn: route.reason.en,
          },
    ),
  };
}

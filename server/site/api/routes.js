/**
 * The Worker's `/api` dispatch table.
 *
 * Every module here is a native `fetch` handler: no `node:*`, no filesystem, no
 * socket. It answers from the same upstreams the Node server uses, with the
 * same response shape, so a layer cannot tell which edition served it — and a
 * route that is not in this table keeps falling to the refusal the capabilities
 * document already published.
 */
import * as celestrak from './celestrak.js';
import * as launches from './launches.js';
import * as overpass from './overpass.js';
import * as weather from './weather.js';
import * as weatherEffects from './weather-effects.js';
import * as wind from './wind.js';
import * as cyclones from './cyclones.js';
import * as gbfs from './gbfs.js';
import * as inaturalist from './inaturalist.js';
import * as radio from './radio.js';
import * as news from './news.js';
import * as transit from './transit.js';
import * as rail from './rail.js';
import * as terrain from './terrain.js';
import * as geocode from './geocode.js';
import * as route from './route.js';
import * as installations from './installations.js';
import * as cctv from './cctv.js';
import * as gnss from './gnss.js';
import * as shipwrecks from './shipwrecks.js';
import * as firePerimeters from './fire-perimeters.js';
import * as droneAirspace from './drone-airspace.js';
import * as ghostmaps from './ghostmaps.js';
import * as live from './live.js';
import * as businesses from './businesses.js';
import * as model from './model.js';
import * as macro from './macro.js';
import * as gdp from './gdp.js';
import { SERVED_ROUTES } from './served.js';

/** A handler owns a path and everything under it. */
export const API = Object.freeze([
  celestrak,
  launches,
  overpass,
  weatherEffects,
  weather,
  wind,
  cyclones,
  gbfs,
  inaturalist,
  radio,
  news,
  transit,
  rail,
  terrain,
  geocode,
  route,
  installations,
  cctv,
  gnss,
  shipwrecks,
  firePerimeters,
  droneAirspace,
  ghostmaps,
  live,
  businesses,
  model,
  macro,
  gdp,
]);

/** A module may declare a route as a path or as `{ path, methods }`. */
function pathOf(entry) {
  return typeof entry === 'string' ? entry : (entry?.path ?? '');
}

/** The module that answers `pathname`, or null. Exact paths win over prefixes. */
export function handlerFor(pathname) {
  let prefixed = null;
  for (const api of API) {
    for (const entry of api.routes) {
      const pattern = pathOf(entry);
      if (pattern.endsWith('*')) {
        const prefix = pattern.slice(0, -1).replace(/\/$/, '');
        if (pathname === prefix || pathname.startsWith(`${prefix}/`))
          prefixed ||= api;
      } else if (pathname === pattern) {
        return api;
      }
    }
  }
  return prefixed;
}

/** The patterns this table must answer, checked against the published list. */
export function dispatchedRoutes() {
  return API.flatMap((api) => api.routes.map(pathOf));
}

/** Routes promised by the capabilities document but answered by nobody. */
export function missingHandlers() {
  return SERVED_ROUTES.filter((pattern) => {
    const probe = pattern.endsWith('*')
      ? `${pattern.slice(0, -1)}probe`
      : pattern;
    return !handlerFor(probe);
  });
}

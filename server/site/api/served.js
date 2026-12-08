/**
 * The `/api` routes this edition really answers, as the capabilities document
 * publishes them.
 *
 * One list, two readers: `server/site/capabilities.mjs` marks these enabled for
 * the front, and `server/site/api/routes.js` must dispatch every one of them to
 * a handler — a route listed here with no handler is a promise the site cannot
 * keep, so a test checks the two stay identical.
 *
 * A `*` suffix covers the children of a path (`/api/rail/*` serves
 * `/api/rail/feeds` and `/api/rail/trains/mbta-rail`).
 */
export const SERVED_ROUTES = Object.freeze([
  '/api/celestrak',
  '/api/celestrak/*',
  '/api/celestrak-satcat',
  '/api/celestrak-satcat/*',
  '/api/launches',
  '/api/overpass',
  '/api/overpass/status',
  '/api/osm/features',
  '/api/weather',
  '/api/weather/*',
  '/api/weather-effects',
  '/api/wind',
  '/api/wind/*',
  '/api/cyclones',
  '/api/gbfs',
  '/api/gbfs/*',
  '/api/inaturalist/grid',
  '/api/radio/stations',
  '/api/radio/click/*',
  '/api/news/feed',
  '/api/news/hotspots',
  '/api/news/outline',
  '/api/transit/*',
  '/api/rail/*',
  '/api/terrain/heights',
  '/api/geocode',
  '/api/geocode/status',
  '/api/route',
  '/api/military-installations',
  '/api/cctv',
  '/api/cctv/*',
  '/api/gnss-integrity',
  '/api/shipwrecks',
  '/api/fire-perimeters',
  '/api/fire-perimeters/*',
  '/api/drone-airspace',
  '/api/model',
  '/api/model/*',
  '/api/pipeline/macro/points',
  '/api/pipeline/macro/world/points',
  '/api/pipeline/macro/regions/points',
  '/api/pipeline/macro/countries/points',
  '/api/pipeline/gdp/points',
  '/api/pipeline/gdp/status',
  '/api/live/catalog',
  '/api/live/fetch',
  '/api/businesses/registers',
  '/api/businesses/book',
  '/api/pipeline/businesses/clusters',
  '/api/pipeline/businesses/completeness',
  '/api/ghostmaps/catalog',
  '/api/ghostmaps/events',
  '/api/ghostmaps/file/*',
]);

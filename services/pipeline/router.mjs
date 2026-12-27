/* Couche 4 — table de routage. Elle route, elle ne décide rien. */

import * as atlas from './controllers/atlas.mjs';
import * as ckan from './controllers/ckan.mjs';
import * as datasets from './controllers/datasets.mjs';
import * as deliveries from './controllers/deliveries.mjs';
import * as forward from './controllers/forward.mjs';
import * as integration from './controllers/integration.mjs';
import * as layers from './controllers/layers.mjs';
import * as mcp from './controllers/mcp.mjs';
import * as mcpHttp from './controllers/mcpHttp.mjs';
import * as points from './controllers/points.mjs';
import * as qualification from './controllers/qualification.mjs';
import * as status from './controllers/status.mjs';
import { notFound, serveStatic } from './http/static.mjs';

/** Chaque branche nomme un contrôleur ; l'ordre est celui de l'API publiée. */
export async function route(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health' || pathname === '/healthz') return status.health(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/status')
    return status.status(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/log')
    return status.log(req, res, url);

  /* ---- L'ingestion en bloc, en lecture seule ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion')
    return status.ingestion(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion/log')
    return status.ingestionLog(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion/count')
    return status.ingestionCount(req, res);

  if (req.method === 'GET' && pathname === '/ingestion')
    return status.ingestionPage(req, res);

  /* ---- Les livraisons de données : un dossier de livraison parmi les autres sources ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/deliveries')
    return deliveries.overview(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/deliveries/catalog')
    return deliveries.catalog(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/deliveries/layer')
    return deliveries.layer(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/deliveries/geometry')
    return deliveries.geometry(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/datasets')
    return datasets.datasets(req, res, url);

  if (req.method === 'POST' && pathname === '/api/pipeline/scan')
    return datasets.scan(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/run')
    return datasets.run(req, res);

  /* ---- Le MCP maison : CKAN, macro et entreprises sont des sources ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/mcp')
    return mcp.mcpInfo(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/mcp')
    return mcp.mcpCommand(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/sources')
    return mcp.sources(req, res);

  /* ---- La qualification des sources : la file, le schéma, une fiche ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/qualification')
    return qualification.overview(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/qualification/queue')
    return qualification.queue(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/qualification/schema')
    return qualification.schema(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/qualification/task')
    return qualification.task(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/qualification/status')
    return qualification.status(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/ckan')
    return qualification.ckan(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/read')
    return qualification.readOpen(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/snapshot')
    return qualification.snapshot(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/queue')
    return qualification.enqueue(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/status')
    return qualification.changeStatus(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/qualification/fiches')
    return qualification.submitFiche(req, res);

  const ficheRoute = pathname.match(
    /^\/api\/pipeline\/qualification\/([a-z0-9][a-z0-9._-]*)$/,
  );
  if (req.method === 'GET' && ficheRoute)
    return qualification.fiche(req, res, ficheRoute[1]);

  /* ---- L'intégration : une source qualifiée jusqu'à une couche servie ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/integration')
    return integration.overview(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/integration/queue')
    return integration.queue(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/integration/job')
    return integration.job(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/integration/layer')
    return integration.layer(req, res, url);

  if (req.method === 'POST' && pathname === '/api/pipeline/integration/enqueue')
    return integration.enqueue(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/integration/retry')
    return integration.retry(req, res);

  if (req.method === 'POST' && pathname === '/api/pipeline/integration/run')
    return integration.run(req, res);

  if (pathname.startsWith('/api/pipeline/provider/'))
    return points.provider(req, res, url, pathname);

  if (req.method === 'GET' && pathname === '/api/pipeline/sources/ckan/analysis')
    return ckan.analysis(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas')
    return atlas.overview(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas/sql/status')
    return atlas.sqlStatus(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas/discover')
    return atlas.discover(req, res, url);

  const atlasRoute = pathname.match(
    /^\/api\/pipeline\/atlas\/([a-z0-9-]+)\/(status|points)$/,
  );
  if (req.method === 'GET' && atlasRoute) {
    const [, layerId, action] = atlasRoute;
    return atlas.layer(req, res, url, layerId, action);
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/layers')
    return points.layers(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/gdp/status')
    return layers.gdpStatus(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/gdp/points')
    return layers.gdpPoints(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/defibrillators/status')
    return layers.defibrillatorStatus(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/defibrillators/points')
    return layers.defibrillatorPoints(req, res, url);

  for (const theme of ['libraries', 'pharmacies']) {
    if (req.method === 'GET' && pathname === `/api/pipeline/${theme}/status`)
      return layers.placeStatus(req, res, theme);
    if (req.method === 'GET' && pathname === `/api/pipeline/${theme}/points`)
      return layers.placePoints(req, res, url, theme);
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/macro/points')
    return points.macroPoints(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/businesses/points')
    return points.businessPoints(req, res, url);

  /* ---- CKAN : le silo est lu par le pipeline, sans MCP séparé ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/status')
    return ckan.status(req, res);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/survey')
    return ckan.survey(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/catalog')
    return ckan.catalog(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/inspect')
    return ckan.inspect(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/records')
    return ckan.records(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/points')
    return ckan.points(req, res, url);

  if (req.method === 'POST' && pathname === '/api/pipeline/ckan/extract')
    return ckan.extract(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/services')
    return ckan.services(req, res, url);

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/geojson')
    return ckan.geojson(req, res, url);

  // The macro and business layers already exist; the pipeline connects them
  // instead of letting each one call StarNet directly. A new sub-route does
  // not need a second cable here.
  if (
    req.method === 'GET' &&
    (pathname.startsWith('/api/pipeline/macro/') ||
      pathname.startsWith('/api/pipeline/businesses/'))
  )
    return forward.forward(req, res, url, pathname);

  if (String(req.url || '').startsWith('/api/')) return notFound(req, res);

  /* ---- Le MCP maison en HTTP Streamable : une route, une clé d'en-tête ---- */
  if (pathname === '/mcp') {
    if (req.method === 'GET') return mcpHttp.mcpDescription(req, res);
    if (req.method === 'POST') return mcpHttp.mcpStreamable(req, res);
    return mcpHttp.mcpMethodNotAllowed(req, res);
  }

  return serveStatic(req, res, pathname);
}

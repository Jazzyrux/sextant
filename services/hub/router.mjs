/**
 * Table de routage du hub — couche 4 : choisir un contrôleur, rien de plus.
 *
 * Aucune requête SQL, aucun calcul de ligne ici : chaque branche nomme une
 * route et passe la main. Les codes 404/401/400 sont ceux du hub historique.
 */

import { authorized, cors, readBody, send } from './http.mjs';
import { health } from './controllers/health.mjs';
import { connections } from './controllers/connections.mjs';
import {
  aggregates,
  source,
  sources,
} from './controllers/sources.mjs';
import { datasets, refresh } from './controllers/datasets.mjs';
import { layer, layers } from './controllers/layers.mjs';
import { query } from './controllers/query.mjs';

export async function handleRequest(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health' && req.method === 'GET') return health(res);

  if (!pathname.startsWith('/api/v1')) return send(res, 404, { error: 'route inconnue' });
  if (!authorized(req)) return send(res, 401, { error: 'jeton requis' });

  const route = pathname.slice('/api/v1'.length) || '/';

  try {
    if (route === '/connections' && req.method === 'GET') return await connections(res);
    if (route === '/sources' && req.method === 'GET') return sources(res);
    if (route.startsWith('/sources/') && req.method === 'GET') {
      const id = decodeURIComponent(route.slice('/sources/'.length));
      return await source(res, id, { live: url.searchParams.get('live') === '1' });
    }
    if (route === '/aggregates' && req.method === 'GET') return aggregates(res);
    if (route === '/datasets' && req.method === 'GET')
      return datasets(res, { wait: url.searchParams.get('wait') === '1' });
    if (route === '/layers' && req.method === 'GET') return layers(res);
    if (route.startsWith('/layers/') && req.method === 'GET') {
      const id = decodeURIComponent(route.slice('/layers/'.length));
      return await layer(res, id);
    }
    if (route === '/query' && req.method === 'POST') return query(res, await readBody(req));
    if (route === '/refresh' && req.method === 'POST') {
      const body = await readBody(req);
      return await refresh(res, { connectionId: body.connection });
    }
    return send(res, 404, { error: 'route inconnue' });
  } catch (error) {
    return send(res, 400, { error: String(error?.message || error) });
  }
}

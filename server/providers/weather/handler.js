/**
 * Couche 4 — interface. Les quatre routes `/api/weather`, dont le catalogue.
 *
 * Elle lit la requête, contrôle la liste blanche des paramètres, appelle le
 * service et écrit la réponse. Aucune règle NOAA ici.
 */
import { PRODUCTS } from './products.js';

export function createWeatherHandler(service) {
  function json(res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(status === 429 ? { 'Retry-After': '2' } : {}),
    });
    res.end(JSON.stringify(body));
  }

  return async function handler(req, res) {
    const controller = new AbortController();
    const close = () => controller.abort();
    res.once?.('close', close);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET')
        return json(res, 405, { error: 'method_not_allowed' });
      if (!['/products', '/manifest', '/tile', '/image'].includes(url.pathname))
        return json(res, 404, { error: 'not_found' });
      const allowed =
        url.pathname === '/products'
          ? []
          : url.pathname === '/manifest'
            ? ['product']
            : url.pathname === '/image'
              ? ['product', 'time', 'size', 'bbox']
              : ['product', 'time', 'z', 'x', 'y', 'size'];
      if (
        req.url.length > 512 ||
        [...url.searchParams.keys()].some(
          (key) =>
            !allowed.includes(key) || url.searchParams.getAll(key).length !== 1,
        )
      )
        return json(res, 400, { error: 'invalid_weather_query' });
      if (url.pathname === '/products')
        return json(res, 200, service.products());
      const product = url.searchParams.get('product');
      if (!Object.hasOwn(PRODUCTS, product))
        return json(res, 400, { error: 'unknown_weather_product' });
      const request = {
        product,
        pathname: url.pathname,
        size: url.searchParams.get('size'),
        bbox: url.searchParams.get('bbox'),
        coords:
          url.pathname === '/tile'
            ? ['z', 'x', 'y'].map((key) => url.searchParams.get(key))
            : null,
        time: url.searchParams.get('time'),
        signal: controller.signal,
      };
      if (url.pathname === '/manifest') {
        const body = await service.manifest(request);
        if (!body) return;
        return json(res, 200, body);
      }
      const bytes = await service.image(request);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(bytes);
    } catch (error) {
      if (!controller.signal.aborted)
        json(
          res,
          error.status === 400 || error.status === 429 ? error.status : 503,
          {
            error:
              error.status === 400 || error.status === 429
                ? error.code
                : 'weather_upstream_unavailable',
          },
        );
    } finally {
      res.removeListener?.('close', close);
    }
  };
}

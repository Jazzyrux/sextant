/* Couche 4 — proxy de streaming vers un fournisseur. Aucune règle métier. */

import http from 'node:http';

import { sendJson } from './json.mjs';
import { providerTarget } from '../services/providers.mjs';

function providerUnavailable(res, source, error) {
  const body = JSON.stringify({
    error: String(error?.message || error).slice(0, 300),
    code: 'PROVIDER_UNAVAILABLE',
    provider: source.id,
    transport: source.transport,
  });
  res.writeHead(503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/** Une porte unique, en streaming : JSON, images, tuiles et SSE passent. */
export function proxyProvider(req, res, source, rest, search) {
  let target;
  try {
    target = providerTarget(source, rest, search);
  } catch (error) {
    return sendJson(res, 400, {
      error: String(error?.message || error).slice(0, 300),
      code: 'PROVIDER_PATH_INVALID',
    });
  }
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  delete headers['proxy-connection'];
  delete headers['transfer-encoding'];
  headers.origin = target.origin;
  headers['sec-fetch-site'] = 'same-origin';
  const upstream = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers,
      timeout: 180_000,
    },
    (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('provider timeout')));
  upstream.on('error', (error) => {
    if (!res.headersSent) providerUnavailable(res, source, error);
    else res.destroy();
  });
  req.pipe(upstream);
}

/**
 * Réponses HTTP — couche 4 (interface) : format, code, en-têtes. Aucune règle.
 */

export function sendJson(res, status, body, extraHeaders = null) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  res.end(json);
}

export function fail(_req, res, error) {
  if (res.headersSent) return res.destroy();
  console.error('[starnet] route failed:', error?.stack || error);
  sendJson(res, 500, {
    error: 'StarNet a échoué sur cette route.',
    detail: String(error?.message || error).slice(0, 300),
  });
}

export function notFound(req, res) {
  if (String(req.url || '').startsWith('/api/'))
    return sendJson(res, 404, { error: 'Unknown agent route' });
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

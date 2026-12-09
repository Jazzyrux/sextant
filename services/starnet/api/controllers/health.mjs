/**
 * Garde d'entrée — couche 4 : /health répond, une route non-API est refusée,
 * tout le reste passe. Aucune règle métier.
 */

import { sendJson } from '../http/respond.mjs';

export function healthGuard(req, res, next) {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname === '/health')
    return sendJson(res, 200, {
      ok: true,
      service: 'starnet',
      role: 'starnet',
      pid: process.pid,
      uptime: Math.round(process.uptime()),
    });
  if (pathname.startsWith('/api/')) return next();
  // 4180 is the brain's API only. The single StarNet interface is the
  // harness on 8787; this process serves no page and no second dashboard.
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('StarNet 4180 sert uniquement l’API. Interface unique : http://127.0.0.1:8787/');
}

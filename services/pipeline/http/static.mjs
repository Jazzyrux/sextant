/* Couche 4 — service de fichiers statiques. Aucune règle métier. */

import fs from 'node:fs';
import path from 'node:path';

import { SHARED, STATIC } from '../config.mjs';
import { sendJson } from './json.mjs';

const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
});

export function notFound(req, res) {
  if (String(req.url || '').startsWith('/api/'))
    return sendJson(res, 404, { error: 'Unknown pipeline route' });
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

export function serveStatic(req, res, pathname) {
  const relative =
    pathname === '/' || pathname === '/index.html'
      ? 'index.html'
      : pathname === '/ingestion'
        ? 'ingestion.html'
        : pathname === '/station.css'
          ? '../shared/station.css'
          : pathname.replace(/^\/+/, '');
  const shared = relative.startsWith('../shared/');
  const base = shared ? SHARED : STATIC;
  const name = shared ? relative.slice('../shared/'.length) : relative;
  const file = path.resolve(base, name);
  if (!file.startsWith(`${base}${path.sep}`) && file !== base)
    return notFound(req, res);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return notFound(req, res);
  }
  if (!stat.isFile()) return notFound(req, res);
  res.writeHead(200, {
    'Content-Type':
      MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': file.endsWith('.html')
      ? 'no-store'
      : 'public, max-age=300',
  });
  fs.createReadStream(file).pipe(res);
}

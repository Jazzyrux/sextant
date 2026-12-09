/**
 * Transport HTTP du hub — couche 4 : en-têtes, corps, jeton.
 *
 * Aucune règle métier ici : ces fonctions ne savent pas ce qu'est une source
 * ni une couche. Elles écrivent une réponse et lisent une requête.
 */

import { ALLOWED_ORIGINS, TOKEN } from './config.mjs';

export function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
}

export function send(res, status, payload, contentType = 'application/json; charset=utf-8') {
  const body =
    typeof payload === 'string' ? payload : `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

export function authorized(req) {
  if (!TOKEN) return true;
  const header = req.headers.authorization || '';
  return header === `Bearer ${TOKEN}`;
}

export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 500_000) throw new Error('corps trop volumineux');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

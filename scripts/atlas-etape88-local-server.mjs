// Étape 88 — serveur local de mesure (même Worker logique, actifs publics, R2 en mémoire).
// Sert /api/ai/constructibilite en SSE et les actifs statiques ; latence R2 simulée par --r2-ms.
// Sert uniquement aux mesures locales tant que le site hébergé est indisponible (quota).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { repondreConstructibilite } from './atlas-constructibilite.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const PORT = Number(arg('port', 8899));
const R2MS = Math.max(0, Number(arg('r2-ms', 80)));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const store = new Map();
const cache = {
  get: async (k) => { await pause(R2MS); return store.has(k) ? { text: async () => store.get(k) } : null; },
  put: async (k, v) => { await pause(R2MS); store.set(k, v); },
  delete: async (k) => { await pause(R2MS); store.delete(k); },
  list: async ({ prefix } = {}) => { await pause(R2MS); return { objects: [...store.keys()].filter((k) => k.startsWith(prefix || '')).map((key) => ({ key })), truncated: false }; },
};
const env = {
  ASSETS: { fetch: async (req) => { const p = decodeURIComponent(new URL(req.url).pathname); const f = path.join('public', p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('not found', { status: 404 }); return new Response(fs.readFileSync(f), { status: 200, headers: { 'content-type': p.endsWith('.json') ? 'application/json' : 'application/octet-stream' } }); } },
  AI_SESSIONS: cache,
};
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === 'POST' && u.pathname === '/api/ai/constructibilite') {
    let raw = ''; for await (const chunk of req) raw += chunk;
    let body = {}; try { body = JSON.parse(raw || '{}'); } catch { res.writeHead(400); res.end('bad json'); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'close' });
    const send = (ev, data) => { try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* fermé */ } };
    try {
      const started = Date.now();
      const result = await repondreConstructibilite(body, { env, requestUrl: `http://127.0.0.1:${PORT}/`, fetchImpl: async () => { throw new Error('aucun appel réseau en mode packs'); }, maxNet: 10, startedAt: started, onEvent: send, autoriserDirect: false });
      send('final', { ...result, ms: Date.now() - started });
    } catch (e) { send('erreur', { ok: false, raison: String(e.message || e) }); }
    try { res.end(); } catch { /* fermé */ }
    return;
  }
  if (req.method === 'GET') {
    const f = path.join('public', decodeURIComponent(u.pathname));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : 'application/octet-stream' }); res.end(fs.readFileSync(f)); return; }
  }
  res.writeHead(404); res.end('not found');
});
server.listen(PORT, '127.0.0.1', () => console.log(`ATLAS E88 local server http://127.0.0.1:${PORT} r2Ms=${R2MS}`));

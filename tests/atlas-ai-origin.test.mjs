import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { atlasHttp, atlasRequestOrigin } from '../scripts/atlas-http.mjs';

/** Envoie une requête réelle au plugin ATLAS monté sur un serveur HTTP local. */
function send(port, path, { method = 'POST', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
      },
    );
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

async function withAtlas(handler) {
  const server = http.createServer((req, res) =>
    atlasHttp(req, res, () => {
      res.statusCode = 404;
      res.end('next');
    }),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await handler(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('assistant : l’origine publique traversant le socle donne l’origine réelle au Worker', () => {
  assert.equal(
    atlasRequestOrigin({
      headers: { host: '37.27.83.112.sslip.io', 'x-forwarded-proto': 'https' },
    }),
    'https://37.27.83.112.sslip.io',
  );
  assert.equal(
    atlasRequestOrigin({ headers: { host: 'localhost:5173' } }),
    'http://localhost:5173',
  );
  // Proxy TLS qui termine HTTPS puis relaie en HTTP : l'hôte de l'Origin est
  // celui du proxy, on garde son schéma exact.
  assert.equal(
    atlasRequestOrigin({
      headers: { host: 'atlas.example', 'x-forwarded-proto': 'http', origin: 'https://atlas.example' },
    }),
    'https://atlas.example',
  );
  // Un Origin étranger ne devient jamais l'origine de la requête.
  assert.equal(
    atlasRequestOrigin({
      headers: { host: 'atlas.example', 'x-forwarded-proto': 'https', origin: 'https://evil.example' },
    }),
    'https://atlas.example',
  );
});

test('assistant : /api/ai/chat et /api/ai/sessions ne sont plus refusés en 403 depuis le nom public', async (t) => {
  // Aucune clé cloud ici : le fournisseur distant répond 503, seul le gate
  // d'origine du Worker est mesuré. Le but est l'absence de 403 ORIGIN_DENIED.
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: 'indisponible' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const origin = 'https://37.27.83.112.sslip.io';
  const headers = {
    Host: '37.27.83.112.sslip.io',
    Origin: origin,
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': '37.27.83.112.sslip.io',
  };
  await withAtlas(async (port) => {
    const chat = await send(port, '/api/ai/chat', {
      headers,
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Que vois-tu dans cette zone ?' }], context: { place: 'Europe' } }),
    });
    assert.notEqual(chat.status, 403, 'une requête de la page publique ne doit pas être refusée');
    assert.ok(!chat.body.includes('ORIGIN_DENIED'), chat.body.slice(0, 200));

    const sessions = await send(port, '/api/ai/sessions', {
      headers: { ...headers, 'X-Atlas-Workspace': 'ws-test' },
      body: JSON.stringify({ sessions: [] }),
    });
    assert.notEqual(sessions.status, 403);
    assert.ok(!sessions.body.includes('ORIGIN_DENIED'));

    // Une origine étrangère reste refusée : le correctif n'ouvre pas le gate.
    const foreign = await send(port, '/api/ai/chat', {
      headers: { ...headers, Origin: 'https://evil.example' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Bonjour' }], context: {} }),
    });
    assert.equal(foreign.status, 403);
  });
});

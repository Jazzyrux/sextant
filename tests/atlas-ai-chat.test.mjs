import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('worker IA : catalogue dérivé du dépôt, outils réels et stockage déclaré', async () => {
  const catalog = JSON.parse(await readFile(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const env = {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === '/atlas/ai/catalog.json') {
          return new Response(JSON.stringify(catalog), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 404 });
      },
    },
  };
  const response = await worker.fetch(req('/api/ai/catalog'), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.ok(body.tools.some((tool) => tool.id === 'atlas_zone_flux'));
  assert.ok(body.tools.some((tool) => tool.id === 'atlas_globe_focus'));
  assert.ok(body.layers.zone.some((layer) => layer.key === 'entreprises'));
  assert.ok(body.layers.wfs.some((layer) => layer.key === 'waterways'));
  assert.ok(body.skills.some((skill) => skill.id === 'atlas:zone-analyse'));
  assert.ok(body.skills.length >= 6);
  assert.ok(body.connectors.some((connector) => connector.id === 'seisme'));
  assert.ok(body.mcp.length >= 1);
  assert.equal(body.storage.available, false);
  assert.equal(body.storage.kind, 'none');
  assert.ok(Array.isArray(body.ai.missing) && body.ai.missing.includes('DEEPSEEK_API_KEY'));
});

test('worker IA : sessions sans stockage répondent 503 chiffré, avec KV elles persistent', async () => {
  const unavailable = await worker.fetch(req('/api/ai/sessions'), {});
  assert.equal(unavailable.status, 503);
  const body = await unavailable.json();
  assert.equal(body.code, 'STORAGE_UNAVAILABLE');
  assert.deepEqual(body.missing, ['AI_SESSIONS']);

  const store = new Map();
  const env = {
    AI_SESSIONS: {
      async get(key) { return store.get(key) ?? null; },
      async put(key, value) { store.set(key, value); },
    },
  };
  const saved = await worker.fetch(post('/api/ai/sessions', {
    sessions: [{ id: 's1', title: 'Test', messages: [] }],
    projects: [{ id: 'p1', name: 'Projet' }],
  }), env);
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.storage.available, true);
  const loaded = await worker.fetch(req('/api/ai/sessions'), env);
  assert.equal(loaded.status, 200);
  const loadedBody = await loaded.json();
  assert.equal(loadedBody.sessions[0].id, 's1');
  assert.equal(loadedBody.projects[0].name, 'Projet');
});

test('worker IA : chat SSE, outil réel atlas_list_layers et action globe', async (t) => {
  let call = 0;
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    seen.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
    call += 1;
    if (call === 1) {
      return new Response(JSON.stringify({
        model: 'test-model',
        choices: [{ message: { role: 'assistant', content: null, tool_calls: [
          { id: 'call-1', type: 'function', function: { name: 'atlas_list_layers', arguments: '{}' } },
          { id: 'call-2', type: 'function', function: { name: 'atlas_globe_focus', arguments: '{"lat":48.8566,"lon":2.3522,"zoom":9,"label":"Paris"}' } },
        ] } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      model: 'test-model',
      choices: [{ message: { role: 'assistant', content: '**Paris** est cadré.\n\n```json\n{"ok":true}\n```\n\n- couche réelle' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Montre Paris et les couches' }],
    context: { place: 'Paris', bbox: [2.2, 48.8, 2.5, 48.9], layer: 'fr-entreprises' },
    enabledTools: ['atlas_list_layers', 'atlas_globe_focus'],
  }), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/event-stream/);
  const text = await response.text();
  assert.match(text, /event: meta/);
  assert.match(text, /event: tool/);
  assert.match(text, /atlas_list_layers/);
  assert.match(text, /atlas_globe_focus/);
  assert.match(text, /event: action/);
  assert.match(text, /"type":"focus"/);
  assert.match(text, /event: delta/);
  assert.match(text, /event: done/);
  assert.ok(seen.some((entry) => entry.url.includes('/chat/completions')));
  assert.ok(seen[0].body.tools.some((tool) => tool.function.name === 'atlas_list_layers'));
  assert.ok(!seen[0].body.tools.some((tool) => tool.function.name === 'atlas_zone_flux'));
});

test('worker IA : clé prioritaire, secret jamais renvoyé, et repli 503 clair sans fournisseur', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    seen.push({ url: String(url), auth: options.headers?.Authorization || options.headers?.authorization || null });
    return new Response(JSON.stringify({
      model: 'deepseek-chat',
      choices: [{ message: { role: 'assistant', content: 'Réponse réelle.' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const keyed = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Bonjour' }],
    context: {},
  }), { DEEPSEEK_API_KEY: 'secret-test' });
  assert.equal(keyed.status, 200);
  const text = await keyed.text();
  assert.match(text, /"mode":"key"/);
  assert.match(text, /Réponse réelle/);
  assert.ok(!text.includes('secret-test'));
  assert.ok(seen.some((entry) => entry.url.includes('api.deepseek.com') && entry.auth === 'Bearer secret-test'));

  t.mock.restoreAll?.();
  t.mock.method(globalThis, 'fetch', async () => new Response('indisponible', { status: 500 }));
  const failed = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Bonjour' }],
    context: {},
  }), {});
  assert.equal(failed.status, 503);
  const body = await failed.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, 'AI_UNAVAILABLE');
  assert.ok(body.missing.includes('DEEPSEEK_API_KEY'));
  assert.equal(body.fallback.mode, 'local');
  assert.ok(body.attempts.length >= 1);
  assert.ok(body.attempts.every((attempt) => attempt.ok === false));
});

test('worker IA : chat refuse les corps invalides et les origines étrangères', async () => {
  const bad = await worker.fetch(post('/api/ai/chat', { messages: [] }), {});
  assert.equal(bad.status, 400);
  const origin = await worker.fetch(req('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.test' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }] }),
  }), {});
  assert.equal(origin.status, 403);
  const method = await worker.fetch(req('/api/ai/chat'), {});
  assert.equal(method.status, 405);
});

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
  assert.ok(body.tools.some((tool) => tool.id === 'atlas_cases'));
  assert.ok(body.tools.some((tool) => tool.id === 'atlas_mcp'));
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

test('worker IA : R2, espace de travail, reprise active, recherche serveur et PATCH archives', async () => {
  const bucket = new Map();
  const env = {
    AI_SESSIONS: {
      async get(key) { const raw = bucket.get(key); return raw == null ? null : { text: async () => raw }; },
      async put(key, value) { bucket.set(key, value); },
      createMultipartUpload() { return {}; },
    },
  };
  const alpha = 'ws-alpha1';
  const headers = { 'Content-Type': 'application/json', 'X-Atlas-Workspace': alpha };
  const save = await worker.fetch(req('/api/ai/sessions', {
    method: 'POST', headers,
    body: JSON.stringify({
      workspaceId: alpha,
      sessions: [
        { id: 's1', title: 'Entreprise Lyon', projectId: 'p1', updatedAt: '2026-12-17T10:00:00Z', messages: [{ role: 'user', content: 'Analyse les entreprises' }] },
        { id: 's2', title: 'Autre session', updatedAt: '2026-12-16T10:00:00Z', messages: [] },
      ],
      projects: [
        { id: 'p1', name: 'Veille Lyon', updatedAt: '2026-12-17T10:00:00Z' },
        { id: 'p2', name: 'Projet archivé', updatedAt: '2026-12-16T10:00:00Z' },
      ],
      activeSessionId: 's1', activeProjectId: 'p1',
    }),
  }), env);
  assert.equal(save.status, 200);
  const saved = await save.json();
  assert.equal(saved.storage.kind, 'r2');
  assert.equal(saved.activeSessionId, 's1');
  assert.equal(bucket.has('atlas-ai-sessions/ws-alpha1.json'), true);

  const other = await worker.fetch(req('/api/ai/sessions', { headers: { 'X-Atlas-Workspace': 'ws-beta02' } }), env);
  const otherBody = await other.json();
  assert.equal(otherBody.sessions.length, 0, 'un autre espace ne voit pas les sessions');

  const resumed = await worker.fetch(req('/api/ai/sessions', { headers: { 'X-Atlas-Workspace': alpha } }), env);
  const resumedBody = await resumed.json();
  assert.equal(resumedBody.activeSessionId, 's1');
  assert.equal(resumedBody.projects[0].name, 'Veille Lyon');

  const searchSession = await worker.fetch(req('/api/ai/sessions?q=entreprises&workspace=' + alpha), env);
  const searchBody = await searchSession.json();
  assert.equal(searchBody.matches.sessions.length, 1);
  assert.equal(searchBody.matches.sessions[0].id, 's1');
  assert.equal(searchBody.sessions.length, 2, 'la liste complète reste disponible');

  const searchProject = await worker.fetch(req('/api/ai/sessions?q=veille', { headers: { 'X-Atlas-Workspace': alpha } }), env);
  assert.equal((await searchProject.json()).matches.projects[0].id, 'p1');

  const archive = await worker.fetch(req('/api/ai/sessions', {
    method: 'PATCH', headers, body: JSON.stringify({ target: 'session', id: 's1', action: 'archive' }),
  }), env);
  const archived = await archive.json();
  assert.equal(archived.ok, true);
  assert.equal(archived.sessions.find((entry) => entry.id === 's1').archived, true);
  assert.equal(archived.activeSessionId, 's2', 'la session active bascule vers une session non archivée');

  const restore = await worker.fetch(req('/api/ai/sessions', {
    method: 'PATCH', headers, body: JSON.stringify({ target: 'session', id: 's1', action: 'restore' }),
  }), env);
  assert.equal((await restore.json()).sessions.find((entry) => entry.id === 's1').archived, false);

  const select = await worker.fetch(req('/api/ai/sessions', {
    method: 'PATCH', headers, body: JSON.stringify({ target: 'session', id: 's2', action: 'select' }),
  }), env);
  assert.equal((await select.json()).activeSessionId, 's2');

  const projectArchive = await worker.fetch(req('/api/ai/sessions', {
    method: 'PATCH', headers, body: JSON.stringify({ target: 'project', id: 'p2', action: 'archive' }),
  }), env);
  assert.equal((await projectArchive.json()).projects.find((entry) => entry.id === 'p2').archived, true);

  const restoreProject = await worker.fetch(req('/api/ai/sessions', {
    method: 'PATCH', headers, body: JSON.stringify({ target: 'project', id: 'p2', action: 'restore' }),
  }), env);
  assert.equal((await restoreProject.json()).projects.find((entry) => entry.id === 'p2').archived, false);

  const origin = await worker.fetch(req('/api/ai/sessions', {
    method: 'POST', headers: { ...headers, Origin: 'https://evil.test' }, body: JSON.stringify({ sessions: [] }),
  }), env);
  assert.equal(origin.status, 403);
});

test('worker IA : route MCP HTTP liste et appelle un outil, serveur local en échec clair', async (t) => {
  const catalog = JSON.parse(await readFile(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const env = {
    ASSETS: { async fetch() { return new Response(JSON.stringify(catalog), { status: 200, headers: { 'Content-Type': 'application/json' } }); } },
  };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const message = options.body ? JSON.parse(options.body) : null;
    calls.push({ url: String(url), message, session: options.headers?.['Mcp-Session-Id'] || null });
    if (message?.method === 'initialize') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'mock' } } }), {
        status: 200, headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' },
      });
    }
    if (message?.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (message?.method === 'tools/list') {
      return new Response('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"nws_search_alerts","description":"Alertes actives"}]}}\n\n', {
        status: 200, headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    if (message?.method === 'tools/call') {
      return new Response('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"alertes\\":1}"}]}}\n\n', {
        status: 200, headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    return new Response('{}', { status: 400 });
  });

  const list = await worker.fetch(req('/api/ai/mcp?server=mcp-nws'), env);
  assert.equal(list.status, 200);
  const listBody = await list.json();
  assert.equal(listBody.ok, true);
  assert.equal(listBody.tools[0].name, 'nws_search_alerts');
  assert.ok(calls[0].url.includes('nws.caseyjhand.com/mcp'));
  assert.ok(calls.some((entry) => entry.message?.method === 'notifications/initialized' && entry.session === 'sess-1'));

  const called = await worker.fetch(req('/api/ai/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server: 'mcp-nws', tool: 'nws_search_alerts', arguments: { limit: 1 } }),
  }), env);
  assert.equal(called.status, 200);
  const calledBody = await called.json();
  assert.equal(calledBody.ok, true);
  assert.match(calledBody.text, /alertes/);
  const toolCall = calls.find((entry) => entry.message?.method === 'tools/call');
  assert.equal(toolCall.message.params.name, 'nws_search_alerts');
  assert.deepEqual(toolCall.message.params.arguments, { limit: 1 });

  const local = await worker.fetch(req('/api/ai/mcp?server=mcp-sextant-3d'), env);
  assert.equal(local.status, 409);
  const localBody = await local.json();
  assert.equal(localBody.code, 'MCP_LOCAL_UNAVAILABLE');

  const origin = await worker.fetch(req('/api/ai/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.test' },
    body: JSON.stringify({ server: 'mcp-nws', tool: 'x' }),
  }), env);
  assert.equal(origin.status, 403);
});

test('worker IA : outils étendus exécutés depuis le chat et tableau vide = tout désactivé', async (t) => {
  const catalog = JSON.parse(await readFile(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const env = {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === '/atlas/ai/catalog.json') return new Response(JSON.stringify(catalog), { status: 200, headers: { 'Content-Type': 'application/json' } });
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    },
  };
  const seen = [];
  let step = 0;
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    seen.push({ url: String(url), body });
    step += 1;
    if (step === 1) {
      return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: null, tool_calls: [
        { id: 'call-1', type: 'function', function: { name: 'atlas_skill', arguments: '{"id":"atlas:couches"}' } },
        { id: 'call-2', type: 'function', function: { name: 'atlas_route', arguments: '{"path":"/api/atlas/inventory"}' } },
      ] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: 'Outils étendus OK.' } }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  });
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Liste les couches et l’inventaire' }], context: {},
    enabledTools: ['atlas_skill', 'atlas_route'],
  }), env);
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /atlas:couches/);
  assert.match(text, /\/api\/atlas\/inventory/);
  assert.equal(seen[0].body.tools.length, 2);
  assert.ok(seen[0].body.tools.some((tool) => tool.function.name === 'atlas_skill'));
  assert.ok(!seen[0].body.tools.some((tool) => tool.function.name === 'atlas_zone_flux'));
  const toolMessages = seen[1].body.messages.filter((message) => message.role === 'tool').map((message) => message.content).join('\n');
  assert.match(toolMessages, /"skill":"atlas:couches"/);
  assert.match(toolMessages, /"route":"\/api\/atlas\/inventory"/);

  seen.length = 0;
  step = 0;
  const noTools = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Bonjour' }], context: {}, enabledTools: [],
  }), env);
  assert.equal(noTools.status, 200);
  await noTools.text();
  assert.equal(seen[0].body.tools, undefined, 'un tableau vide désactive tous les outils');
});

test('worker IA : atlas_cases cherche dans les 10 000 cas d’usage réels depuis le chat', async (t) => {
  const catalog = JSON.parse(await readFile(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const casesDir = new URL('../public/atlas/catalogue-cas/', import.meta.url);
  const env = {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === '/atlas/ai/catalog.json') return new Response(JSON.stringify(catalog), { status: 200 });
        if (url.pathname.startsWith('/atlas/catalogue-cas/')) {
          try {
            const name = url.pathname.slice('/atlas/catalogue-cas/'.length);
            const text = await readFile(new URL(name, casesDir), 'utf8');
            return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
          } catch { return new Response('{}', { status: 404 }); }
        }
        return new Response('{}', { status: 200 });
      },
    },
  };
  const seen = [];
  let step = 0;
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    seen.push({ url: String(url), body });
    step += 1;
    if (step === 1) {
      return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: null, tool_calls: [
        { id: 'call-1', type: 'function', function: { name: 'atlas_cases', arguments: '{"q":"boulangerie","limit":2}' } },
      ] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: 'Cas trouvés.' } }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  });
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Cas d’usage boulangerie' }], context: {}, enabledTools: ['atlas_cases'],
  }), env);
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /"name":"atlas_cases"/);
  assert.match(text, /"total":10000/);
  const toolWire = seen[1].body.messages.find((message) => message.role === 'tool')?.content || '';
  assert.match(toolWire, /"ok":true,"route":"\/api\/atlas\/catalogue-cas"/);
  assert.match(toolWire, /"total":10000/);
  assert.match(toolWire, /"id":"ATL-/);
  assert.ok(toolWire.length < 12000, 'le résultat complet tient sous la limite de 12 000 caractères');
});

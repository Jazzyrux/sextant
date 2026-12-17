import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const source = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/atlas/ai-workspace.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const boot = await readFile(new URL('../public/atlas/boot-deferred.js', import.meta.url), 'utf8');

const catalog = {
  ok: true,
  tools: [
    { id: 'atlas_zone_flux', label: 'Flux par zone', description: 'Interroge /api/atlas/zone-flux.', route: '/api/atlas/zone-flux' },
    { id: 'atlas_globe_focus', label: 'Cadrer le globe', description: 'Ramène le globe sur une zone.', route: null },
  ],
  layers: {
    zone: [{ key: 'entreprises', id: 'fr-entreprises', label: 'Entreprises et établissements actifs', unit: 'établissements' }],
    wfs: [{ key: 'waterways', id: 'lignes-france-waterways', label: "Cours d'eau", unit: 'tracés' }],
  },
  skills: [{ id: 'atlas:zone-analyse', name: 'Analyser une zone avec les flux réels', description: 'Procédure réelle', source: 'scripts/atlas-ai-catalog.mjs' }],
  connectors: [{ id: 'seisme', label: 'Séismes planétaires · USGS 24 h', theme: 'Séisme', points: 49, lines: 0, endpoint: 'https://earthquake.usgs.gov/', license: 'Domaine public' }],
  mcp: [{ id: 'mcp-sextant-3d', label: 'Serveur MCP Sextant 3D (stdio local)', kind: 'mcp', transport: 'stdio', source: 'mcp/sextant-3d' }],
  storage: { available: false, kind: 'none' },
  ai: { keyed: false, provider: null, missing: ['DEEPSEEK_API_KEY'], keyless: ['kilo-gateway'] },
};

const zonePayload = {
  ok: true, layer: 'entreprises', layerId: 'fr-entreprises', label: 'Entreprises et établissements actifs',
  unit: 'établissements', objects: 4, objectsRead: 7, placed: 4, matched: 7, pages: 2, bytes: 1234, latencyMs: 50,
  source: { name: 'API Recherche d’Entreprises', endpoint: 'https://recherche-entreprises.api.gouv.fr/', license: 'Licence Ouverte 2.0' },
  features: [{ title: 'ACME', lat: 45.75, lon: 4.85, properties: { nom: 'ACME' } }],
  bbox: [4.8, 45.7, 4.9, 45.8],
};

function sseResponse(events) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const [event, data] of events) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

function createApp({ storage = null, chat = null, zone = zonePayload } = {}) {
  const window = new Window({ url: 'https://atlas.test/' });
  window.document.body.innerHTML = '<main id="scene"></main><div class="mini"></div><div id="placeLabel"></div><div id="panels"></div><div id="cards"></div>';
  if (storage) window.localStorage.setItem('atlas.ai.workspace.v1', storage);
  const calls = { focusZone: [], action: [], toggle: [], fetch: [] };
  window.matchMedia = () => ({ matches: false });
  window.toast = () => {};
  window.ATLAS_EXPERIENCE = {
    getContext: () => ({
      place: 'Lyon', camera: { lat: 45.75, lon: 4.85, zoom: 500, W: 1000, H: 800, CX: 500, CY: 400, lens: 'Carte' },
      selected: { id: 'p1', name: 'Lyon', lat: 45.75, lon: 4.85, kind: 'city' },
      active: new Set(['city']),
    }),
    focusZone: (target) => { calls.focusZone.push(target); return true; },
    action: (name, payload) => { calls.action.push({ name, payload }); },
  };
  window.ATLAS_LIVE = {
    enabledIds: () => ['fr-entreprises'],
    isOn: (id) => id === 'fr-entreprises',
    toggle: async (id, on) => { calls.toggle.push({ id, on }); return true; },
  };
  window.ATLAS_ZONE_FLUX = { viewBBox: () => [4.8, 45.7, 4.9, 45.8], catalog: () => [] };
  const fetch = async (url, options = {}) => {
    const target = String(url);
    calls.fetch.push(target);
    if (target === '/api/ai/catalog') return new Response(JSON.stringify(catalog), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (target === '/api/ai/sessions') {
      return new Response(JSON.stringify({ ok: false, code: 'STORAGE_UNAVAILABLE', error: 'Stockage serveur absent', missing: ['AI_SESSIONS'] }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    if (target === '/api/ai/chat') {
      if (typeof chat === 'function') return chat(options);
      return new Response(JSON.stringify({ ok: false, code: 'AI_UNAVAILABLE', error: 'IA indisponible', missing: ['DEEPSEEK_API_KEY'], attempts: [] }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('/api/atlas/zone-flux')) return new Response(JSON.stringify(zone), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
  };
  const sandbox = {
    window, document: window.document, localStorage: window.localStorage, fetch,
    navigator: window.navigator, console, Intl, URL, Date, Math, Number, String, Array, Object, Map, Set, Promise, RegExp, JSON,
    setTimeout, clearTimeout, AbortController, Response, ReadableStream, TextEncoder, TextDecoder,
    matchMedia: window.matchMedia, KeyboardEvent: window.KeyboardEvent, Event: window.Event,
  };
  vm.runInNewContext(source, sandbox, { filename: 'ai-workspace.js' });
  return { window, calls };
}

const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

test('bascule globe <-> chat : bouton, raccourci Alt+I, contexte conservé et transition réduite', async () => {
  const app = createApp();
  await wait();
  const { window } = app;
  const root = window.document.getElementById('atlas-ai');
  assert.ok(root, 'espace IA monté');
  assert.ok(window.document.getElementById('aiModeToggle'), 'bouton de bascule présent');
  assert.equal(window.document.body.classList.contains('ai-mode-chat'), false);
  assert.equal(root.getAttribute('aria-hidden'), 'true');

  window.document.getElementById('aiModeToggle').click();
  assert.equal(window.document.body.classList.contains('ai-mode-chat'), true);
  assert.equal(root.getAttribute('aria-hidden'), 'false');
  const strip = window.document.getElementById('aiw-context-strip').textContent;
  assert.match(strip, /Lyon/);
  assert.match(strip, /fr-entreprises/);
  assert.match(strip, /Sélection/);

  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'i', code: 'KeyI', altKey: true, bubbles: true }));
  assert.equal(window.document.body.classList.contains('ai-mode-chat'), false);
  assert.equal(root.getAttribute('aria-hidden'), 'true');

  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(css, /body\.ai-mode-chat #scene\{transform:scale/);
  assert.match(css, /@keyframes aiw-msg-in/);
  assert.match(css, /@media\(max-width:900px\)/);
  assert.match(css, /@media\(max-width:420px\)/);
  assert.match(html, /ai-workspace\.css/);
  assert.match(boot, /ai-workspace\.js/);
});

test('onglets IA : outils, connecteurs MCP, skills, projets liés à la zone et stockage local', async () => {
  const app = createApp();
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  const tab = (name) => window.document.querySelector(`[data-aiw-tab="${name}"]`).click();

  tab('tools');
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Flux par zone/);
  const checkbox = window.document.querySelector('[data-tool-toggle="atlas_zone_flux"]');
  assert.equal(checkbox.checked, true);
  checkbox.checked = false;
  checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.ok(!JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1')).enabledTools.includes('atlas_zone_flux'));

  tab('connectors');
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Séismes planétaires/);
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Serveur MCP Sextant 3D/);
  window.document.querySelector('[data-connector-use="seisme"]').click();
  assert.match(window.document.getElementById('aiw-context-strip').textContent, /Connecteur/);

  tab('skills');
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Analyser une zone avec les flux réels/);
  window.document.querySelector('[data-skill-use="atlas:zone-analyse"]').click();
  assert.match(window.document.getElementById('aiw-context-strip').textContent, /Skill/);

  tab('projects');
  const form = window.document.querySelector('[data-project-create]');
  form.elements.name.value = 'Veille Lyon';
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait();
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.equal(saved.projects[0].name, 'Veille Lyon');
  assert.deepEqual(saved.projects[0].layers, ['fr-entreprises']);
  assert.match(window.document.getElementById('aiw-context-strip').textContent, /Veille Lyon/);
  assert.match(window.document.getElementById('aiw-storage-note').textContent, /Stockage local uniquement/);
});

test('chat streaming : Markdown, bloc de code, carte liée au globe, action et reprise de session', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'deepseek', label: 'DeepSeek', model: 'deepseek-chat', mode: 'key', keyless: false }],
    ['tool', { name: 'atlas_zone_flux', args: { layer: 'entreprises' }, result: { ok: true, layer: 'entreprises', layerId: 'fr-entreprises', label: 'Entreprises', unit: 'établissements', objects: 4, objectsRead: 7, placed: 4, pages: 2, source: { name: 'API Recherche d’Entreprises', license: 'Licence Ouverte 2.0' }, globe: { type: 'focus', lat: 45.75, lon: 4.85, zoom: 9, layerId: 'fr-entreprises', label: 'Lyon' } } }],
    ['action', { type: 'focus', lat: 45.75, lon: 4.85, zoom: 9, layerId: 'fr-entreprises', label: 'Lyon' }],
    ['delta', { text: '**Lyon** contient 4 objets réels.\n\n```json\n{"objects":4}\n```\n\n- source vérifiée' }],
    ['done', { ok: true, mode: 'key', provider: 'deepseek', model: 'deepseek-chat' }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window, calls } = app;
  window.document.getElementById('aiModeToggle').click();
  const input = window.document.getElementById('aiw-input');
  input.value = 'Analyse les entreprises de la zone';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  const messages = window.document.getElementById('aiw-messages');
  assert.match(messages.innerHTML, /<strong>Lyon<\/strong>/);
  assert.match(messages.innerHTML, /class="aiw-code"/);
  assert.match(messages.innerHTML, /"objects":4/);
  assert.match(messages.innerHTML, /Voir sur le globe/);
  assert.match(messages.innerHTML, /zone flux/);
  assert.ok(calls.focusZone.some((target) => target.lat === 45.75 && target.lon === 4.85), 'action globe appliquée en arrière-plan');
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.equal(saved.sessions[0].messages.length, 2);
  assert.equal(saved.sessions[0].messages[1].mode, 'key');
  assert.equal(saved.sessions[0].messages[1].cards.length, 1);

  window.document.querySelector('[data-card-action="focus"]').click();
  await wait(30);
  assert.equal(window.document.body.classList.contains('ai-mode-chat'), false, 'la carte ramène au globe');

  const resumed = createApp({ storage: JSON.stringify(saved) });
  await wait();
  assert.match(resumed.window.document.getElementById('aiw-messages').textContent, /Lyon contient 4 objets réels/);
  assert.equal(resumed.window.document.getElementById('aiw-session-title').textContent, 'Analyse les entreprises de la zone');
});

test('repli clair sans clé : mode local, chiffres exacts de la route réelle, aucune invention', async () => {
  const app = createApp({
    chat: () => new Response(JSON.stringify({
      ok: false, code: 'AI_UNAVAILABLE', error: 'IA indisponible : HTTP 500',
      missing: ['DEEPSEEK_API_KEY'], attempts: [{ provider: 'kilo-gateway', ok: false, error: 'HTTP 500' }],
      fallback: { mode: 'local' },
    }), { status: 503, headers: { 'Content-Type': 'application/json' } }),
  });
  await wait();
  const { window, calls } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Analyse les entreprises de la zone';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(120);
  const text = window.document.getElementById('aiw-messages').textContent;
  assert.match(text, /Repli clair/);
  assert.match(text, /Mode local — aucune IA générative/);
  assert.match(text, /4 établissements/);
  assert.match(text, /7\/7/);
  assert.match(text, /2 page\(s\)/);
  assert.match(text, /1[\s\u202f]?234 o/);
  assert.match(text, /50 ms/);
  assert.match(text, /API Recherche d’Entreprises/);
  assert.match(window.document.getElementById('aiw-messages').innerHTML, /Voir sur le globe/);
  assert.ok(calls.fetch.some((url) => url.startsWith('/api/atlas/zone-flux?layer=entreprises')));
  assert.ok(calls.focusZone.some((target) => target.label === 'Entreprises et établissements actifs'));
  assert.equal(window.document.querySelector('.aiw-mode.local')?.textContent, 'Mode local');
});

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
    { id: 'atlas_simulation', label: 'Simulation ATLAS', description: 'Exécute une simulation réelle.', route: '/api/atlas/simulation' },
  ],
  layers: {
    zone: [{ key: 'entreprises', id: 'fr-entreprises', label: 'Entreprises et établissements actifs', unit: 'établissements' }],
    wfs: [{ key: 'waterways', id: 'lignes-france-waterways', label: "Cours d'eau", unit: 'tracés' }],
  },
  skills: [{ id: 'atlas:zone-analyse', name: 'Analyser une zone avec les flux réels', description: 'Procédure réelle', source: 'scripts/atlas-ai-catalog.mjs' }],
  connectors: [{ id: 'seisme', label: 'Séismes planétaires · USGS 24 h', theme: 'Séisme', points: 49, lines: 0, endpoint: 'https://earthquake.usgs.gov/', license: 'Domaine public' }],
  mcp: [
    { id: 'mcp-sextant-3d', label: 'Serveur MCP Sextant 3D (stdio local)', kind: 'mcp', transport: 'stdio', source: 'mcp/sextant-3d' },
    { id: 'mcp-data-gouv', label: 'Serveur MCP mcp.data.gouv.fr', kind: 'mcp', transport: 'http', endpoint: 'https://mcp.data.gouv.fr/mcp', source: 'public/atlas/mcp-data-gouv.js' },
  ],
  mcpLayers: [],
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

function createApp({ storage = null, chat = null, zone = zonePayload, server = null, storageAvailable = false } = {}) {
  const window = new Window({ url: 'https://atlas.test/' });
  window.document.body.innerHTML = '<main id="scene"></main><div class="mini"></div><div id="placeLabel"></div><div id="panels"></div><div id="cards"></div>';
  if (storage) window.localStorage.setItem('atlas.ai.workspace.v1', storage);
  const calls = { focusZone: [], action: [], toggle: [], fetch: [], sessions: [] };
  const state = server || { sessions: [], projects: [], activeSessionId: null, activeProjectId: null };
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
    if (target === '/api/ai/catalog') {
      const payload = { ...catalog, storage: storageAvailable ? { available: true, kind: 'r2' } : catalog.storage };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('/api/ai/sessions')) {
      const method = options.method || 'GET';
      const body = options.body ? JSON.parse(options.body) : null;
      calls.sessions.push({ method, url: target, headers: options.headers || {}, body });
      if (!storageAvailable) {
        return new Response(JSON.stringify({ ok: false, code: 'STORAGE_UNAVAILABLE', error: 'Stockage serveur absent', missing: ['AI_SESSIONS'] }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
      const json = (payload) => new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (method === 'GET') {
        const query = target.includes('?q=') ? normText(decodeURIComponent(target.split('?q=')[1] || '')) : '';
        const sessions = query ? state.sessions.filter((entry) => normText(`${entry.title} ${entry.messages.map((m) => m.content).join(' ')}`).includes(query)) : state.sessions;
        const projects = query ? state.projects.filter((entry) => normText(entry.name).includes(query)) : state.projects;
        return json({ ok: true, storage: { available: true, kind: 'r2' }, sessions: state.sessions, projects: state.projects, activeSessionId: state.activeSessionId, activeProjectId: state.activeProjectId, savedAt: '2026-12-17T10:00:00.000Z', ...(query ? { matches: { query, sessions, projects } } : {}) });
      }
      if (method === 'POST') {
        state.sessions = Array.isArray(body?.sessions) ? body.sessions : state.sessions;
        state.projects = Array.isArray(body?.projects) ? body.projects : state.projects;
        state.activeSessionId = body?.activeSessionId ?? state.activeSessionId;
        state.activeProjectId = body?.activeProjectId ?? state.activeProjectId;
        return json({ ok: true, storage: { available: true, kind: 'r2' }, savedAt: '2026-12-17T10:00:00.000Z' });
      }
      if (method === 'PATCH') {
        const list = body?.target === 'project' ? state.projects : state.sessions;
        const item = list.find((entry) => entry.id === body?.id);
        if (item) {
          if (body.action === 'archive') item.archived = true;
          if (body.action === 'restore') item.archived = false;
          if (body.action === 'select') {
            if (body.target === 'project') state.activeProjectId = body.id;
            else state.activeSessionId = body.id;
          }
        }
        return json({ ok: true, storage: { available: true, kind: 'r2' }, sessions: state.sessions, projects: state.projects, activeSessionId: state.activeSessionId, activeProjectId: state.activeProjectId, savedAt: '2026-12-17T10:00:00.000Z' });
      }
    }
    if (target.startsWith('/atlas/connectors/')) {
      return new Response(JSON.stringify({
        id: 'seisme', label: 'Séismes planétaires · USGS 24 h', theme: 'Séisme', points: 49, lines: 0,
        source: 'USGS Earthquake Hazards Program', endpoint: 'https://earthquake.usgs.gov/', license: 'Domaine public (USGS)',
        snapshot: { at: '2026-12-15T00:12:00Z' }, note: 'Instantané public test.',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('/api/atlas/simulation')) {
      const payload = {
        ok: true, statut: 'resultat', cas: { id: 'ATL-00051', territoire: 'Allemagne — Bade-Wurtemberg' },
        type: 'dynamique_prix', libelle: 'Dynamique des prix immobiliers', bbox: [2.32, 48.871, 2.33, 48.879],
        parametres: { zone: 'Test Paris' },
        score: { global: 100, max: 100, min: 100, mailles: 1, conformes: 1 },
        rendu: { mode: 'tableau_classe', cellules: [], tableau: { colonnes: [], lignes: [] } },
        tableau: { colonnes: ['rang', 'libelle', 'score'], lignes: [{ rang: 1, id: 'maille:0:0', libelle: 'Maille 1-1', score: 100, conforme: true, metriques: { ventes: 123102, prix_m2: 78327.77 } }] },
        totaux: { objetsLus: 1, maillesOccupees: 1 },
        sources: [{ couche: 'dvf', objetsLus: 1, source: 'Repli local existant (fr-dvf-sales)' }],
        blocages: [],
        exports: { csv: '/api/atlas/simulation?cas=ATL-00051&format=csv', texte: '/api/atlas/simulation?cas=ATL-00051&format=texte', geojson: '/api/atlas/simulation?cas=ATL-00051&format=geojson', pdf: '/api/atlas/simulation?cas=ATL-00051&format=pdf' },
      };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('/api/atlas/catalogue-cas')) {
      return new Response(JSON.stringify({
        ok: true, total: 10000, filtered: 1, page: 1, pages: 1, limit: 5,
        cases: [{ id: 'ATL-00001', famille: 'Commerce et distribution', secteur: 'Boulangerie-pâtisserie', decision: 'Cibler les boulangeries de l’Ain.' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('/api/ai/mcp')) {
      if (options.method === 'POST') {
        return new Response(JSON.stringify({ ok: true, server: 'mcp-data-gouv', tool: 'search_datasets', text: '{"results":1}' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ ok: true, server: 'mcp-data-gouv', label: 'Serveur MCP mcp.data.gouv.fr', tools: [{ name: 'nws_search_alerts', description: 'Alertes actives' }, { name: 'search_datasets', description: 'Cherche des jeux de données' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
    navigator: window.navigator, console, Intl, URL, URLSearchParams, Date, Math, Number, String, Array, Object, Map, Set, Promise, RegExp, JSON,
    setTimeout, clearTimeout, AbortController, Response, ReadableStream, TextEncoder, TextDecoder,
    matchMedia: window.matchMedia, KeyboardEvent: window.KeyboardEvent, Event: window.Event,
  };
  vm.runInNewContext(source, sandbox, { filename: 'ai-workspace.js' });
  return { window, calls };
}

const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const normText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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

test('synchronisation R2 : code d’espace, reprise active serveur, recherche serveur et archives', async () => {
  const server = {
    sessions: [{ id: 'srv-1', title: 'Entreprises Lyon', projectId: null, createdAt: '2026-12-17T09:00:00Z', updatedAt: '2026-12-17T10:00:00Z', archived: false, messages: [{ role: 'user', content: 'Analyse les entreprises' }] }],
    projects: [{ id: 'p-arch', name: 'Projet archivé serveur', createdAt: '2026-12-15T09:00:00Z', updatedAt: '2026-12-15T10:00:00Z', archived: true, layers: [] }],
    activeSessionId: 'srv-1', activeProjectId: null,
  };
  const app = createApp({ server, storageAvailable: true });
  await wait(120);
  const { window, calls } = app;
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.match(saved.workspaceId, /^ws-[a-z0-9]+$/);
  assert.equal(saved.activeSessionId, 'srv-1', 'la session active serveur est reprise');
  assert.equal(saved.sessions[0].id, 'srv-1');
  assert.equal(saved.projects[0].id, 'p-arch');
  assert.match(window.document.getElementById('aiw-messages').textContent, /Analyse les entreprises/);
  assert.match(window.document.getElementById('aiw-storage-note').textContent, /R2|Synchronisé/);
  assert.match(window.document.getElementById('aiw-storage-note').textContent, new RegExp(saved.workspaceId));
  assert.ok(calls.sessions.some((call) => call.method === 'GET' && call.headers['X-Atlas-Workspace'] === saved.workspaceId));

  const search = window.document.getElementById('aiw-session-search');
  search.value = 'Lyon';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await wait(380);
  assert.ok(calls.sessions.some((call) => call.url.startsWith('/api/ai/sessions?q=Lyon')), 'recherche envoyée au serveur');
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Entreprises Lyon/);

  window.document.querySelector('[data-aiw-tab="archives"]').click();
  assert.match(window.document.getElementById('aiw-side-body').textContent, /Projet archivé serveur/);
  window.document.querySelector('[data-project-archive="p-arch"]').click();
  await wait(40);
  const afterRestore = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.equal(afterRestore.projects.find((project) => project.id === 'p-arch').archived, false);
  assert.ok(calls.sessions.some((call) => call.method === 'PATCH' && call.body?.target === 'project' && call.body?.action === 'restore'));

  const join = window.document.querySelector('[data-sync-join]');
  join.elements.code.value = 'ws-autres1';
  join.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(80);
  const joined = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.equal(joined.workspaceId, 'ws-autres1');
  assert.ok(calls.sessions.some((call) => call.method === 'GET' && call.headers['X-Atlas-Workspace'] === 'ws-autres1'));
});

test('outils : état d’échec clair, et repli local sur connecteur natif et serveur MCP', async () => {
  const failingChat = () => sseResponse([
    ['meta', { provider: 'test', label: 'Test', model: 'm', keyless: true }],
    ['tool', { name: 'atlas_zone_flux', args: { layer: 'entreprises' }, result: { ok: false, status: 500, error: 'HTTP 500' } }],
    ['delta', { text: 'Échec outil.' }],
    ['done', { ok: true, mode: 'keyless' }],
  ]);
  const app = createApp({ chat: failingChat });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Analyse la zone';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  window.document.querySelector('[data-aiw-tab="tools"]').click();
  const toolsText = window.document.getElementById('aiw-side-body').textContent;
  assert.match(toolsText, /Échec/);
  assert.match(toolsText, /HTTP 500/);

  const connectorApp = createApp();
  await wait();
  const cw = connectorApp.window;
  cw.document.getElementById('aiModeToggle').click();
  cw.document.querySelector('[data-aiw-tab="connectors"]').click();
  cw.document.querySelector('[data-connector-use="seisme"]').click();
  cw.document.getElementById('aiw-input').value = 'état du connecteur';
  cw.document.getElementById('aiw-form').dispatchEvent(new cw.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  assert.match(cw.document.getElementById('aiw-messages').textContent, /49 points/);
  assert.ok(connectorApp.calls.fetch.some((url) => url === '/atlas/connectors/seisme.json'));

  const mcpApp = createApp();
  await wait();
  const mw = mcpApp.window;
  mw.document.getElementById('aiModeToggle').click();
  mw.document.querySelector('[data-aiw-tab="connectors"]').click();
  mw.document.querySelector('[data-connector-use="mcp-data-gouv"]').click();
  mw.document.getElementById('aiw-input').value = 'outils mcp';
  mw.document.getElementById('aiw-form').dispatchEvent(new mw.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  assert.match(mw.document.getElementById('aiw-messages').textContent, /nws_search_alerts/);
  assert.ok(mcpApp.calls.fetch.some((url) => url === '/api/ai/mcp?server=mcp-data-gouv'));

  const casesApp = createApp();
  await wait();
  const k = casesApp.window;
  k.document.getElementById('aiModeToggle').click();
  k.document.getElementById('aiw-input').value = 'cas d’usage boulangerie';
  k.document.getElementById('aiw-form').dispatchEvent(new k.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  assert.match(k.document.getElementById('aiw-messages').textContent, /ATL-00001/);
  assert.ok(casesApp.calls.fetch.some((url) => url.startsWith('/api/atlas/catalogue-cas?limit=5&q=boulangerie')));
});

test('chat IA simulation : préremplit le cas ATL, exécute la route réelle et propose les exports', async () => {
  const app = createApp();
  await wait();
  const { window, calls } = app;
  const runCalls = [];
  window.ATLAS_SIMULATION = { runCase: async (id) => { runCalls.push(id); return null; } };
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Lance la simulation ATL-00051';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  const messages = window.document.getElementById('aiw-messages');
  assert.match(messages.textContent, /Mode local/);
  assert.match(messages.textContent, /ATL-00051/);
  assert.match(messages.textContent, /Score global : 100\/100/);
  assert.match(messages.textContent, /Exports :/);
  assert.match(messages.innerHTML, /data-card-action="simulation"/);
  assert.match(messages.innerHTML, /Ouvrir la simulation/);
  assert.match(messages.innerHTML, /Télécharger CSV/);
  assert.match(messages.innerHTML, /Télécharger GeoJSON/);
  assert.match(messages.innerHTML, /Télécharger PDF/);
  assert.match(messages.innerHTML, /\/api\/atlas\/simulation\?cas=ATL-00051&amp;format=csv/);
  assert.match(messages.innerHTML, /\/api\/atlas\/simulation\?cas=ATL-00051&amp;format=geojson/);
  assert.match(messages.innerHTML, /\/api\/atlas\/simulation\?cas=ATL-00051&amp;format=pdf/);
  assert.ok(calls.fetch.some((url) => url === '/api/atlas/simulation?cas=ATL-00051'));
  const action = window.document.querySelector('[data-card-action="simulation"]');
  assert.ok(action);
  action.click();
  await wait(20);
  assert.deepEqual(runCalls, ['ATL-00051']);
});

test('chat IA outil atlas_simulation : carte structurée avec score, blocages et exports', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'test', label: 'Test', model: 'm', keyless: true }],
    ['tool', { name: 'atlas_simulation', args: { cas: 'ATL-00051' }, result: { ok: true, status: 200, cas: 'ATL-00051', type: 'dynamique_prix', statut: 'resultat', rendu: 'tableau_classe', score: { global: 100 }, tableau: { total: 1, lignes: [] }, blocages: [], exports: { csv: '/api/atlas/simulation?cas=ATL-00051&format=csv', texte: '/api/atlas/simulation?cas=ATL-00051&format=texte', geojson: '/api/atlas/simulation?cas=ATL-00051&format=geojson', pdf: '/api/atlas/simulation?cas=ATL-00051&format=pdf' } } }],
    ['delta', { text: 'Simulation exécutée pour ATL-00051.' }],
    ['done', { ok: true, mode: 'keyless' }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window, calls } = app;
  window.ATLAS_SIMULATION = { runCase: async (id) => { calls.simulationRun = id; return null; } };
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Exécute le cas ATL-00051';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const messages = window.document.getElementById('aiw-messages');
  assert.match(messages.textContent, /Simulation ATL-00051/);
  assert.match(messages.textContent, /Score 100\/100/);
  assert.match(messages.innerHTML, /Ouvrir la simulation/);
  assert.match(messages.innerHTML, /Télécharger CSV/);
  assert.match(messages.innerHTML, /Télécharger GeoJSON/);
  assert.match(messages.innerHTML, /Télécharger PDF/);
  assert.match(messages.innerHTML, /Télécharger le résultat/);
  window.document.querySelector('[data-card-action="simulation"]').click();
  await wait(20);
  assert.equal(calls.simulationRun, 'ATL-00051');
});

test('étape 42 — étapes d’outils SSE lisibles, source/chemin et actions carte appliquées une seule fois', async () => {
  const showLayer = { type: 'map', action: 'showLayer', layerId: 'canada-roads', on: true, label: 'Canada Roads' };
  const frameZone = { type: 'map', action: 'frameZone', bbox: '-1.3,43.8,-0.2,44.7', zoom: 8, label: 'Landes' };
  const loadDataset = {
    type: 'map', action: 'loadDataset', layerId: 'lignes-france-roads',
    dataset: { id: 'lignes-france-roads', label: 'Routes (France, IGN — flux WFS)', url: '/api/atlas/wfs-zone?layer=roads', format: 'flux', unit: 'tracés', source: 'IGN', license: 'Licence Ouverte 2.0' },
  };
  const chat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: true }],
    ['tool_call', { callId: 'c1', name: 'atlas_search_layers', args: { q: 'routes' }, step: 1 }],
    ['tool', { callId: 'c1', name: 'atlas_search_layers', args: { q: 'routes' }, step: 1, source: { name: 'Catalogue ATLAS', path: '/api/ai/catalog' }, path: '/api/ai/catalog', result: { ok: true, count: 1, layers: [{ id: 'canada-roads' }], action: showLayer } }],
    ['action', { ...showLayer, tool: 'atlas_search_layers', callId: 'c1' }],
    ['tool_call', { callId: 'c2', name: 'atlas_map', args: { action: 'frameZone', place: 'Landes' }, step: 2 }],
    ['tool', { callId: 'c2', name: 'atlas_map', args: { action: 'frameZone', place: 'Landes' }, step: 2, source: { name: 'API Géoplateforme — Géocodage' }, path: 'sse:action', result: { ok: true, action: frameZone } }],
    ['action', { ...frameZone, tool: 'atlas_map', callId: 'c2' }],
    ['tool_call', { callId: 'c3', name: 'atlas_map', args: { action: 'loadDataset', layerId: 'lignes-france-roads' }, step: 3 }],
    ['tool', { callId: 'c3', name: 'atlas_map', args: { action: 'loadDataset', layerId: 'lignes-france-roads' }, step: 3, source: { name: 'Catalogue ATLAS des couches' }, path: 'sse:action', result: { ok: true, action: loadDataset } }],
    ['action', { ...loadDataset, tool: 'atlas_map', callId: 'c3' }],
    ['delta', { text: 'La couche des routes est chargée sur les Landes.' }],
    ['done', { ok: true, mode: 'key' }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window, calls } = app;
  const enabled = new Set(['fr-entreprises']);
  const toasts = [];
  window.toast = (message) => { toasts.push(String(message)); };
  window.ATLAS_LIVE.isOn = (id) => enabled.has(id);
  window.ATLAS_LIVE.toggle = async (id, on) => { calls.toggle.push({ id, on }); if (on) enabled.add(id); else enabled.delete(id); return true; };
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Affiche les routes du département des Landes';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(260);
  const messages = window.document.getElementById('aiw-messages');
  const text = messages.textContent;
  const html = messages.innerHTML;
  assert.equal(window.document.querySelectorAll('.aiw-tool-step').length, 3);
  assert.equal(window.document.querySelectorAll('.aiw-tool-step[data-tool-state="ok"]').length, 3);
  assert.match(text, /atlas_search_layers/);
  assert.match(text, /q: routes/);
  assert.match(text, /atlas_map/);
  assert.match(text, /action: frameZone/);
  assert.match(text, /place: Landes/);
  assert.match(text, /action: loadDataset/);
  assert.match(text, /Catalogue ATLAS/);
  assert.match(text, /\/api\/ai\/catalog/);
  assert.match(text, /API Géoplateforme — Géocodage/);
  assert.match(text, /sse:action/);
  assert.match(html, /Réussi/);
  assert.equal(calls.toggle.filter((entry) => entry.id === 'canada-roads').length, 1, 'showLayer appliqué une fois');
  assert.equal(calls.toggle.filter((entry) => entry.id === 'lignes-france-roads').length, 1, 'loadDataset appliqué une fois');
  assert.equal(calls.focusZone.length, 1, 'frameZone appliqué une fois');
  assert.equal(calls.focusZone[0].lat, 44.25);
  assert.equal(calls.focusZone[0].lon, -0.75);
  assert.equal(calls.focusZone[0].zoom, 8);
  assert.equal(calls.focusZone[0].label, 'Landes');
  assert.ok(toasts.some((message) => /Chargement de Routes/.test(message)));
  assert.ok(toasts.some((message) => /Jeu chargé : Routes.*IGN.*Licence Ouverte 2\.0/.test(message)));
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  const assistant = saved.sessions[0].messages[1];
  assert.equal(assistant.actions.length, 3, 'aucune action dupliquée dans la session');
  assert.equal(assistant.actions[0].callId, 'c1');
  assert.equal(assistant.actions[2].callId, 'c3');
  assert.equal(assistant.toolSteps.length, 3);
});

test('étape 42 — erreur SSE et done.ok=false : message clair, maxSteps et retryAfterSeconds', async () => {
  const loopChat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: true }],
    ['error', { code: 'TOOL_LOOP_LIMIT', error: 'Limite de 8 tours d’outils atteinte sans réponse finale.', steps: 8, maxSteps: 8 }],
    ['delta', { text: '\n\n**Erreur (TOOL_LOOP_LIMIT)** : Limite de 8 tours d’outils atteinte sans réponse finale.' }],
    ['done', { ok: false, code: 'TOOL_LOOP_LIMIT', error: 'Limite de 8 tours d’outils atteinte sans réponse finale.', mode: 'key' }],
  ]);
  const app = createApp({ chat: loopChat });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Boucle outils';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const messages = window.document.getElementById('aiw-messages');
  assert.match(messages.textContent, /Erreur TOOL_LOOP_LIMIT/);
  assert.match(messages.textContent, /8 étape\(s\) sur 8 avant la limite/);
  assert.equal(messages.querySelectorAll('.aiw-error').length, 1);
  assert.equal(messages.querySelector('.aiw-typing'), null);
  assert.equal((messages.textContent.match(/Limite de 8 tours/g) || []).length, 1, 'message d’erreur non dupliqué');

  const rateChat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: true }],
    ['done', { ok: false, code: 'RATE_LIMITED', error: 'Débit fournisseur dépassé', status: 429, retryAfterSeconds: 12, mode: 'key' }],
  ]);
  const rateApp = createApp({ chat: rateChat });
  await wait();
  const rw = rateApp.window;
  rw.document.getElementById('aiModeToggle').click();
  rw.document.getElementById('aiw-input').value = 'Requête limitée';
  rw.document.getElementById('aiw-form').dispatchEvent(new rw.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const rateMessages = rw.document.getElementById('aiw-messages');
  assert.match(rateMessages.textContent, /Erreur RATE_LIMITED/);
  assert.match(rateMessages.textContent, /Débit fournisseur dépassé/);
  assert.match(rateMessages.textContent, /HTTP 429/);
  assert.match(rateMessages.textContent, /nouvelle tentative dans 12 s/);
  assert.equal(rateMessages.querySelector('.aiw-typing'), null);
});

test('étape 42 — meta.toolsSupported=false : avertissement sobre, réponse sans outils', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: false, toolsRefused: 'tools_non_supportes' }],
    ['delta', { text: 'Le fournisseur répond sans appeler d’outil.' }],
    ['done', { ok: true, mode: 'key', toolsSupported: false }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Quelles couches ?';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const messages = window.document.getElementById('aiw-messages');
  assert.equal(messages.querySelectorAll('.aiw-notice').length, 1);
  assert.match(messages.textContent, /Sans outils/);
  assert.match(messages.textContent, /répond sans appels d’outils/);
  assert.match(messages.textContent, /Le fournisseur répond sans appeler d’outil/);
  assert.equal(messages.querySelectorAll('.aiw-tool-step').length, 0);
});

test('étape 42 — tool_call seul puis erreur : étape d’outil visible et état d’échec lisible', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: true }],
    ['tool_call', { callId: 'c1', name: 'atlas_read_layer', args: { layer: 'inconnue', bbox: '-1,43,-0.2,44.7' }, step: 1 }],
    ['tool', { callId: 'c1', name: 'atlas_read_layer', args: { layer: 'inconnue', bbox: '-1,43,-0.2,44.7' }, step: 1, source: { name: 'Catalogue ATLAS' }, path: '/api/atlas/zones', result: { ok: false, code: 'LAYER_UNKNOWN', error: 'Couche inconnue du catalogue : inconnue.', path: '/api/atlas/zones' } }],
    ['error', { code: 'AI_TIMEOUT', error: 'Délai de réponse IA dépassé.' }],
    ['done', { ok: false, code: 'AI_TIMEOUT', error: 'Délai de réponse IA dépassé.', mode: 'key' }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Lis la couche inconnue';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const messages = window.document.getElementById('aiw-messages');
  assert.equal(messages.querySelectorAll('.aiw-tool-step[data-tool-state="err"]').length, 1);
  assert.match(messages.textContent, /Échec/);
  assert.match(messages.textContent, /Couche inconnue du catalogue : inconnue\./);
  assert.match(messages.textContent, /layer: inconnue/);
  assert.match(messages.textContent, /Catalogue ATLAS/);
  assert.match(messages.textContent, /\/api\/atlas\/zones/);
  assert.match(messages.textContent, /Erreur AI_TIMEOUT/);
  assert.match(messages.textContent, /Délai de réponse IA dépassé\./);
});

test('étape 50 — plan, passes, révision et vérification affichés dans le chat', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'deepseek-v4.1-flash:free', mode: 'key', keyless: false, toolsRequested: true, toolsSupported: true, maxPasses: 12, maxMs: 90000, agent: { mode: 'agent', maxPasses: 12, maxMs: 90000, toolTimeoutMs: 20000, plan: true, verification: true, multiPass: true } }],
    ['pass', { pass: 1, maxPasses: 12, maxMs: 90000, phase: 'analyse', remainingMs: 88000 }],
    ['tool_call', { callId: 'p1', name: 'atlas_plan', args: { steps: ['Identifier les couches utiles', 'Charger les entreprises'] }, step: 1, pass: 1 }],
    ['tool', { callId: 'p1', name: 'atlas_plan', args: { steps: ['Identifier les couches utiles', 'Charger les entreprises'] }, step: 1, pass: 1, result: { ok: true, type: 'plan', objectif: 'Prospection des entreprises de l’Oise', steps: ['Identifier les couches utiles', 'Charger les entreprises'], revision: 1 } }],
    ['plan', { revision: 1, objectif: 'Prospection des entreprises de l’Oise', steps: ['Identifier les couches utiles', 'Charger les entreprises'], reason: null, pass: 1 }],
    ['verification', { callId: 'p1', name: 'atlas_plan', pass: 1, ok: true, checks: ['outil ok'], blockers: [], counters: {} }],
    ['pass', { pass: 2, maxPasses: 12, maxMs: 90000, phase: 'observation', observed: 1, remainingMs: 80000 }],
    ['tool_call', { callId: 't1', name: 'atlas_list_layers', args: {}, step: 2, pass: 2 }],
    ['tool', { callId: 't1', name: 'atlas_list_layers', args: {}, step: 2, pass: 2, result: { ok: true, zone: [], wfs: [] } }],
    ['verification', { callId: 't1', name: 'atlas_list_layers', pass: 2, ok: true, checks: ['outil ok', 'compteurs: objects=4'], blockers: [], counters: { objects: 4 } }],
    ['tool_call', { callId: 'p2', name: 'atlas_plan', args: { steps: ['Identifier les couches utiles', 'Charger les entreprises', 'Lister les limites'] }, step: 2, pass: 2 }],
    ['tool', { callId: 'p2', name: 'atlas_plan', args: { steps: ['Identifier les couches utiles', 'Charger les entreprises', 'Lister les limites'] }, step: 2, pass: 2, result: { ok: true, type: 'plan', objectif: 'Prospection des entreprises de l’Oise', steps: ['Identifier les couches utiles', 'Charger les entreprises', 'Lister les limites'], raison: 'Ajout d’une étape de vérification', revision: 2 } }],
    ['plan', { revision: 2, objectif: 'Prospection des entreprises de l’Oise', steps: ['Identifier les couches utiles', 'Charger les entreprises', 'Lister les limites'], reason: 'Ajout d’une étape de vérification', pass: 2 }],
    ['verification', { callId: 'p2', name: 'atlas_plan', pass: 2, ok: true, checks: ['outil ok'], blockers: [], counters: {} }],
    ['pass', { pass: 3, maxPasses: 12, maxMs: 90000, phase: 'observation', observed: 2, remainingMs: 70000 }],
    ['delta', { text: 'Conclusion chiffrée de la mission.' }],
    ['done', { ok: true, mode: 'key', passes: 3, maxPasses: 12, maxMs: 90000 }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Prépare une mission de prospection des entreprises de l’Oise';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(220);
  const messages = window.document.getElementById('aiw-messages');
  const plan = messages.querySelector('.aiw-plan');
  assert.ok(plan, 'plan affiché');
  assert.equal(plan.getAttribute('data-plan-revision'), '2');
  assert.match(plan.textContent, /révisé/);
  assert.match(plan.textContent, /Identifier les couches utiles/);
  assert.match(plan.textContent, /Lister les limites/);
  assert.match(plan.textContent, /Ajout d’une étape de vérification/);
  assert.equal(plan.querySelectorAll('li').length, 3);
  const pass = messages.querySelector('.aiw-pass');
  assert.ok(pass, 'passe affichée');
  assert.equal(pass.getAttribute('data-pass'), '3');
  assert.match(pass.textContent, /Passe 3\/12/);
  assert.match(pass.textContent, /terminée/);
  const verified = messages.querySelector('[data-tool-call="t1"] .aiw-tool-verify');
  assert.ok(verified, 'vérification visible sur l’étape');
  assert.match(verified.textContent, /Vérifié/);
  assert.match(verified.textContent, /compteurs: objects=4/);
  assert.match(messages.textContent, /Conclusion chiffrée de la mission/);
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  const assistant = saved.sessions[0].messages[1];
  assert.equal(assistant.plan.revision, 2);
  assert.equal(assistant.planHistory.length, 2);
  assert.equal(assistant.passes.length, 3);
  assert.equal(assistant.passesCount, 3);
  assert.equal(assistant.agent.maxPasses, 12);
});

test('étape 50 — mobile 390 px : styles plan et passe sans débordement, cibles 44 px conservées', async () => {
  assert.match(css, /\.aiw-plan\{[^}]*max-width:100%[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.aiw-plan li\{[^}]*min-width:0[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.aiw-pass\{[^}]*flex-wrap:wrap[^}]*min-width:0[^}]*overflow-wrap:anywhere/);
  assert.match(css, /@media\(max-width:420px\)\{[\s\S]*\.aiw-pass-state\{margin-left:0;width:100%;text-align:left\}/);
  assert.match(css, /@media\(pointer:coarse\)\{[\s\S]*\.aiw button,\.aiw input,\.aiw select,\.aiw textarea\{min-height:44px\}/);
  const app = createApp({
    chat: () => sseResponse([
      ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'm', mode: 'key', keyless: false, agent: { maxPasses: 12, maxMs: 90000 } }],
      ['pass', { pass: 2, maxPasses: 12, phase: 'observation', remainingMs: 60000 }],
      ['delta', { text: 'En cours.' }],
      ['done', { ok: true, mode: 'key', passes: 2, maxPasses: 12 }],
    ]),
  });
  await wait();
  app.window.document.getElementById('aiModeToggle').click();
  app.window.document.getElementById('aiw-input').value = 'Mission';
  app.window.document.getElementById('aiw-form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(160);
  assert.match(app.window.document.querySelector('.aiw-pass').textContent, /Passe 2\/12/);
});

test('étape 50 — migration stockage v2 : atlas_plan ajouté aux outils existants non vides', async () => {
  const app = createApp({
    storage: JSON.stringify({ version: 2, workspaceId: 'ws-migration01', enabledTools: ['atlas_list_layers'], sessions: [] }),
    chat: () => sseResponse([
      ['meta', { provider: 'token-harbor', label: 'Token Harbor', model: 'm', mode: 'key', keyless: false }],
      ['delta', { text: 'Plan prêt.' }],
      ['done', { ok: true, mode: 'key', passes: 1, maxPasses: 12 }],
    ]),
  });
  await wait();
  const { window } = app;
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Bonjour';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(120);
  const saved = JSON.parse(window.localStorage.getItem('atlas.ai.workspace.v1'));
  assert.equal(saved.version, 5);
  assert.ok(saved.enabledTools.includes('atlas_list_layers'));
  assert.ok(saved.enabledTools.includes('atlas_plan'));
});

test('étape 55 — carte simulation avec cas objet : le bouton lance le vrai identifiant, jamais [object Object]', async () => {
  const chat = () => sseResponse([
    ['meta', { provider: 'test', label: 'Test', model: 'm', keyless: true }],
    ['tool', { name: 'atlas_simulation', args: { cas: 'ATL-09178' }, result: { ok: true, status: 200, cas: { id: 'ATL-09178', libelle: 'Repli' }, type: 'dynamique_prix', statut: 'resultat', rendu: 'carte_choroplethe', score: { global: 100 }, tableau: { total: 1, lignes: [] }, blocages: [] } }],
    ['delta', { text: 'Simulation exécutée pour ATL-09178.' }],
    ['done', { ok: true, mode: 'keyless' }],
  ]);
  const app = createApp({ chat });
  await wait();
  const { window, calls } = app;
  window.ATLAS_SIMULATION = { runCase: async (id) => { calls.simulationRun = id; return null; } };
  window.document.getElementById('aiModeToggle').click();
  window.document.getElementById('aiw-input').value = 'Exécute le cas ATL-09178';
  window.document.getElementById('aiw-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);
  const messages = window.document.getElementById('aiw-messages');
  assert.match(messages.textContent, /Simulation ATL-09178/);
  assert.doesNotMatch(messages.textContent, /object Object/);
  window.document.querySelector('[data-card-action="simulation"]').click();
  await wait(20);
  assert.equal(calls.simulationRun, 'ATL-09178');
});

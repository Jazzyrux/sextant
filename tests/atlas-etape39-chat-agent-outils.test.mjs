import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';
import { resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const jsonRes = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});

const CARTE_TEST = {
  inventory: {
    schema: 1,
    layers: [{
      id: 'test-layer', label: 'Couche test', unit: 'objets', kind: 'points', source: 'catalog',
      spatial: true, bytes: 100, objects: 2, files: 1, heavy: false, zoneCapable: false,
    }],
  },
  index: {
    writtenAt: '2026-12-17T00:00:00.000Z',
    layers: [{ id: 'test-layer', label: 'Couche test', unit: 'objets', count: 2, points: 2, records: 0, bytes: 100 }],
  },
  layer: {
    ok: true, id: 'test-layer', label: 'Couche test', unit: 'objets',
    points: [
      { lat: 45.76, lon: 4.83, nbval: 2 },
      { lat: 45.77, lon: 4.84, nbval: 3 },
    ],
    records: [],
  },
};

function assetEnv(overrides = {}) {
  const env = {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (Object.prototype.hasOwnProperty.call(overrides, path)) {
          const value = overrides[path];
          if (typeof value === 'function') return value(request);
          return jsonRes(value);
        }
        try {
          const relative = path.startsWith('/') ? path.slice(1) : path;
          const text = await readFile(new URL('../public/' + relative, import.meta.url), 'utf8');
          return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
        }
      },
    },
  };
  return env;
}

function parseSse(text) {
  return text.split('\n\n').map((block) => {
    let event = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (!data.length) return null;
    let parsed = null;
    try { parsed = JSON.parse(data.join('\n')); } catch { parsed = null; }
    return { event, data: parsed };
  }).filter(Boolean);
}

function chatReply(message, status = 200) {
  return jsonRes({ model: 'deepseek-chat', choices: [{ message }] }, status);
}

function toolCall(id, name, args) {
  return { id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } };
}

function chatHandler(sequence, onCall = null) {
  let index = 0;
  const calls = [];
  return {
    calls,
    async fetch(url, options = {}) {
      const target = String(url);
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: target, body });
      if (onCall) {
        const custom = await onCall({ target, body, url });
        if (custom) return custom;
      }
      const entry = typeof sequence === 'function'
        ? sequence({ target, body, index })
        : sequence[Math.min(index, sequence.length - 1)];
      index += 1;
      return typeof entry === 'function' ? entry({ target, body, index }) : entry;
    },
  };
}

test('étape 39 — catalogue dynamique : couches et sources réelles avec compteurs, attributs, source et chemin', async (t) => {
  const mock = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [
        toolCall('c1', 'atlas_search_layers', { q: 'entreprises', limit: 3 }),
        toolCall('c2', 'atlas_search_sources', { q: 'AISStream', part: 1, parts: 2, limit: 2 }),
      ],
    }),
    chatReply({ role: 'assistant', content: 'Deux outils, sources et chemins cités.' }),
  ]);
  t.mock.method(globalThis, 'fetch', mock.fetch);
  const env = { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' };
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Cherche les couches entreprises et la source AISStream' }],
    context: {},
    enabledTools: ['atlas_search_layers', 'atlas_search_sources'],
  }), env);
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  assert.equal(events[0].event, 'meta');
  assert.equal(events[0].data.toolsSupported, true);
  const toolCalls = events.filter((entry) => entry.event === 'tool_call');
  const toolResults = events.filter((entry) => entry.event === 'tool');
  assert.equal(toolCalls.length, 2);
  assert.equal(toolResults.length, 2);
  assert.ok(events.findIndex((entry) => entry.event === 'tool_call') < events.findIndex((entry) => entry.event === 'tool'), 'appel annoncé avant le résultat');
  assert.ok(events.findIndex((entry) => entry.event === 'tool') < events.findIndex((entry) => entry.event === 'delta'), 'résultats avant la réponse finale');

  const layers = toolResults.find((entry) => entry.data.name === 'atlas_search_layers').data;
  assert.equal(layers.result.ok, true);
  assert.ok(layers.result.totals.couches >= 140, 'les couches viennent du catalogue réel');
  const entreprises = layers.result.items.find((item) => item.id === 'fr-entreprises');
  assert.ok(entreprises, 'la couche entreprises est découverte dynamiquement');
  assert.equal(entreprises.routes.zoneFlux, '/api/atlas/zone-flux?layer=entreprises');
  assert.equal(entreprises.attributes.unit, 'établissements');
  assert.ok(Object.prototype.hasOwnProperty.call(entreprises.attributes, 'objects'));
  assert.ok(Object.prototype.hasOwnProperty.call(entreprises.attributes, 'bytes'));
  assert.ok(entreprises.sourcePaths.includes('src/layers/franceIgn/zoneFlux.js'));
  assert.ok(layers.result.source.paths.includes('/data/atlas-zones/inventory.json'));
  assert.ok(Array.isArray(layers.result.path) && layers.result.path.includes('/data/layers/index.json'));

  const sources = toolResults.find((entry) => entry.data.name === 'atlas_search_sources').data;
  assert.equal(sources.result.ok, true);
  assert.equal(sources.result.totals.liveCount, 13848);
  assert.equal(sources.result.totals.liveShards, 70);
  assert.deepEqual(sources.result.scanned.parts, [1, 2]);
  assert.equal(sources.result.scanned.nextPart, 3);
  assert.ok(sources.result.source.paths.includes('/data/live-sources/part-001.json'));
  const ais = sources.result.items.find((item) => /aisstream/i.test(item.id) || /AISStream/i.test(item.name));
  assert.ok(ais, 'la source AISStream est trouvée dans les paquets réels');
  assert.match(ais.url, /^wss:\/\//);
  assert.equal(ais.sourcePath, '/data/live-sources/part-001.json');

  const second = mock.calls[1]?.body;
  const wires = (second?.messages || []).filter((message) => message.role === 'tool');
  assert.equal(wires.length, 2);
  for (const wire of wires) assert.match(wire.content, /"path":/);
  for (const wire of wires) assert.match(wire.content, /"source":/);
  const answer = events.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
  assert.equal(answer, 'Deux outils, sources et chemins cités.');
  assert.equal(events[events.length - 1].event, 'done');
  assert.equal(events[events.length - 1].data.ok, true);
});

test('étape 39 — lecture générique d’une couche, géocodage et fiche de lieu depuis le chat', async (t) => {
  resetZoneBusinessCaches();
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [
        toolCall('r1', 'atlas_read_layer', { layer: 'test-layer', bbox: '4.8,45.7,4.9,45.8', zoom: 8 }),
        toolCall('g1', 'atlas_geocode', { q: 'Lyon' }),
        toolCall('p1', 'atlas_place', { place: 'Lyon', layers: ['test-layer'] }),
      ],
    }),
    chatReply({ role: 'assistant', content: 'Couche, géocodage et fiche de lieu lus.' }),
  ]);
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    const parsed = new URL(target);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Géoplateforme - Géocodage', base_api_url: 'https://geo.exemple.test/geocodage' }] });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/getcapabilities') {
      return jsonRes({
        operations: [{
          id: 'search', url: '/search?',
          parameters: [
            { name: 'q', in: 'query', description: 'chaîne décrivant la localisation' },
            { name: 'limit', in: 'query', description: 'nombre maximum de candidats' },
          ],
        }],
      });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/search') {
      assert.equal(parsed.searchParams.get('q'), 'Lyon');
      return jsonRes({
        features: [{
          geometry: { type: 'Point', coordinates: [4.8357, 45.764] },
          properties: { label: 'Lyon', score: 0.93, type: 'municipality', citycode: '69123', postcode: '69000', city: 'Lyon' },
        }],
      });
    }
    return chat.fetch(url, options);
  });
  const env = {
    ...assetEnv({
      '/data/atlas-zones/inventory.json': CARTE_TEST.inventory,
      '/data/layers/index.json': CARTE_TEST.index,
      '/data/layers/test-layer.json': CARTE_TEST.layer,
    }),
    DEEPSEEK_API_KEY: 'test-key',
  };
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Lis la couche test autour de Lyon' }],
    context: {},
    enabledTools: ['atlas_read_layer', 'atlas_geocode', 'atlas_place'],
  }), env);
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tools = events.filter((entry) => entry.event === 'tool');
  assert.equal(tools.length, 3);

  const read = tools.find((entry) => entry.data.name === 'atlas_read_layer').data;
  assert.equal(read.result.ok, true);
  assert.equal(read.result.layerId, 'test-layer');
  assert.equal(read.result.path, '/api/atlas/zones');
  assert.equal(read.result.nbvalTotal, 5);
  assert.equal(read.result.cellsTotal, 2);
  assert.ok(read.result.source.paths.includes('/data/atlas-zones/inventory.json'));

  const geocode = tools.find((entry) => entry.data.name === 'atlas_geocode').data;
  assert.equal(geocode.result.ok, true);
  assert.equal(geocode.result.lat, 45.764);
  assert.equal(geocode.result.lon, 4.8357);
  assert.equal(geocode.result.label, 'Lyon');
  assert.equal(geocode.result.path, '/api/atlas/zone-travel');
  assert.equal(geocode.result.source.name, 'API Géoplateforme — Géocodage');

  const place = tools.find((entry) => entry.data.name === 'atlas_place').data;
  assert.equal(place.result.ok, true);
  assert.equal(place.result.place.label, 'Lyon');
  assert.equal(place.result.sections.layers.length, 1);
  assert.equal(place.result.sections.layers[0].ok, true);
  assert.equal(place.result.sections.layers[0].path, '/api/atlas/zones');
  assert.ok(place.result.paths.includes('/api/atlas/zone-travel'));
  assert.ok(place.result.paths.includes('/api/atlas/zones'));
  assert.equal(place.result.note, undefined, 'une couche demandée retire la note');
});

test('étape 39 — actions carte atlas_map : showLayer, frameZone (bbox) et loadDataset émises en SSE', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [
        toolCall('m1', 'atlas_map', { action: 'showLayer', layerId: 'test-layer' }),
        toolCall('m2', 'atlas_map', { action: 'frameZone', bbox: '2.2,48.8,2.5,48.9', label: 'Zone test' }),
        toolCall('m3', 'atlas_map', { action: 'loadDataset', layerId: 'test-layer' }),
        toolCall('m4', 'atlas_globe_focus', { bbox: '2.2,48.8,2.5,48.9', label: 'Bbox héritée' }),
      ],
    }),
    chatReply({ role: 'assistant', content: 'Actions carte émises.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const env = {
    ...assetEnv({
      '/data/atlas-zones/inventory.json': CARTE_TEST.inventory,
      '/data/layers/index.json': CARTE_TEST.index,
      '/data/layers/test-layer.json': CARTE_TEST.layer,
    }),
    DEEPSEEK_API_KEY: 'test-key',
  };
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Affiche la couche test et cadre la zone' }],
    context: {},
    enabledTools: ['atlas_map', 'atlas_globe_focus'],
  }), env);
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const actions = events.filter((entry) => entry.event === 'action').map((entry) => entry.data);
  assert.equal(actions.length, 4);
  assert.equal(actions[0].type, 'map');
  assert.equal(actions[0].action, 'showLayer');
  assert.equal(actions[0].layerId, 'test-layer');
  assert.equal(actions[0].on, true);
  assert.equal(actions[1].type, 'map');
  assert.equal(actions[1].action, 'frameZone');
  assert.equal(actions[1].lat, 48.85);
  assert.equal(actions[1].lon, 2.35);
  assert.equal(actions[1].zoom, 9);
  assert.equal(actions[1].bbox, '2.2,48.8,2.5,48.9');
  assert.equal(actions[1].label, 'Zone test');
  assert.equal(actions[2].type, 'map');
  assert.equal(actions[2].action, 'loadDataset');
  assert.equal(actions[2].layerId, 'test-layer');
  assert.equal(actions[2].dataset.id, 'test-layer');
  assert.equal(actions[2].dataset.url, '/data/layers/test-layer.json');
  assert.equal(actions[2].dataset.format, 'json');
  assert.equal(actions[3].type, 'focus');
  assert.equal(actions[3].lat, 48.85);
  assert.equal(actions[3].lon, 2.35);
  assert.equal(actions[3].bbox, '2.2,48.8,2.5,48.9');
  const tools = events.filter((entry) => entry.event === 'tool');
  assert.equal(tools[0].data.path, 'sse:action');
  assert.ok(tools[0].data.result.layer.id === 'test-layer');
});

test('étape 39 — erreur d’outil, arguments invalides et outil inconnu renvoyés au modèle sans casser la boucle', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [
        toolCall('e1', 'outil_inconnu', {}),
        toolCall('e2', 'atlas_geocode', {}),
        toolCall('e3', 'atlas_geocode', '{bad json'),
        toolCall('e4', 'atlas_read_layer', {}),
      ],
    }),
    chatReply({ role: 'assistant', content: 'Erreurs d’outils reçues et expliquées.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Teste les erreurs' }],
    context: {},
    enabledTools: ['atlas_geocode', 'atlas_read_layer'],
  }), { DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tools = events.filter((entry) => entry.event === 'tool');
  assert.equal(tools.length, 4);
  assert.ok(tools.every((entry) => entry.data.result.ok === false));
  assert.equal(tools[1].data.result.code, 'INVALID_ARGS');
  assert.equal(tools[2].data.result.code, 'INVALID_ARGS');
  assert.equal(tools[3].data.result.code, 'INVALID_ARGS');
  assert.match(tools[0].data.result.error, /Outil inconnu/);
  const toolWire = (chat.calls[1]?.body?.messages || []).filter((message) => message.role === 'tool');
  assert.equal(toolWire.length, 4);
  assert.ok(toolWire.every((message) => /"ok":false/.test(message.content)));
  const deltas = events.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
  assert.equal(deltas, 'Erreurs d’outils reçues et expliquées.');
  assert.equal(events[events.length - 1].data.ok, true);
});

test('étape 39 — fournisseur sans support de tools : refus chiffré, repli sans outils et réponse finale', async (t) => {
  const chat = chatHandler([
    jsonRes({ error: { message: 'tools are not supported by this model' } }, 422),
    chatReply({ role: 'assistant', content: 'Réponse sans outils.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Liste les couches' }],
    context: {},
    enabledTools: ['atlas_list_layers'],
  }), { DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const meta = events[0].data;
  assert.equal(events[0].event, 'meta');
  assert.equal(meta.toolsRequested, true);
  assert.equal(meta.toolsSupported, false);
  assert.equal(meta.toolsRefused.status, 422);
  assert.match(meta.toolsRefused.error, /tools are not supported/);
  assert.equal(chat.calls.length, 2);
  assert.ok(Array.isArray(chat.calls[0].body.tools) && chat.calls[0].body.tools.length === 1);
  assert.equal(chat.calls[0].body.tool_choice, 'auto');
  assert.equal(chat.calls[1].body.tools, undefined, 'le nouvel essai retire tools');
  assert.equal(chat.calls[1].body.tool_choice, undefined);
  const deltas = events.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
  assert.equal(deltas, 'Réponse sans outils.');
  const done = events[events.length - 1];
  assert.equal(done.event, 'done');
  assert.equal(done.data.ok, true);
  assert.equal(done.data.toolsSupported, false);
});

test('étape 39 — limite d’itérations : arrêt propre après 12 passes d’outils sans boucle infinie', async (t) => {
  let n = 0;
  const chat = chatHandler(() => {
    n += 1;
    return chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall(`loop-${n}`, 'atlas_list_layers', {})],
    });
  });
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Boucle' }],
    context: {},
    enabledTools: ['atlas_list_layers'],
  }), { DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  assert.equal(chat.calls.length, 12);
  assert.equal(events.filter((entry) => entry.event === 'tool_call').length, 11);
  assert.equal(events.filter((entry) => entry.event === 'tool').length, 11);
  const error = events.find((entry) => entry.event === 'error');
  assert.ok(error);
  assert.equal(error.data.code, 'TOOL_LOOP_LIMIT');
  assert.match(error.data.error, /Budget de 12 passes atteint/);
  assert.equal(error.data.maxPasses, 12);
  const done = events[events.length - 1];
  assert.equal(done.event, 'done');
  assert.equal(done.data.ok, false);
  assert.equal(done.data.code, 'TOOL_LOOP_LIMIT');
  assert.equal(done.data.maxPasses, 12);
});

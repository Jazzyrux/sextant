import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';
import { resoudreZoneAffichage, zoneGeocodeCorrespond } from '../scripts/atlas-simulation.mjs';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const jsonRes = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});

function assetEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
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

test('étape 54 — Lune : département introuvable refusé sans géocodage homonyme ni action', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(String(url));
    if (String(url).includes('/departements')) return jsonRes([]);
    return jsonRes([{ label: 'Rue du Département 75018 Paris', score: 0.44, type: 'street', lat: 48.89, lon: 2.35 }]);
  });
  const res = await resoudreZoneAffichage('département de la Lune', {});
  assert.equal(res.ok, false);
  assert.match(res.error, /introuvable dans le référentiel officiel/);
  assert.match(res.error, /Aucune zone homonyme/);
  assert.equal(res.blocked.reason.includes('Lune'), true);
  assert.equal(calls.length, 1, 'aucun appel de géocodage homonyme ne doit partir');
  assert.match(calls[0], /\/departements\?nom=Lune/);
});

test('étape 54 — homonyme de rue rejeté, commune réelle acceptée', () => {
  assert.equal(zoneGeocodeCorrespond('département de la Lune', {
    label: 'Rue du Département 75018 Paris', score: 0.44, type: 'street',
  }), false);
  assert.equal(zoneGeocodeCorrespond('Lune', {
    label: 'Rue de la Lune 75002 Paris', score: 0.91, type: 'street',
  }), false);
  assert.equal(zoneGeocodeCorrespond('Beauvais', {
    label: 'Beauvais', score: 0.95, type: 'municipality',
  }), true);
});

test('étape 54 — chat Lune : ZONE_UNRESOLVED, aucune action carte, conclusion propre', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('l1', 'atlas_zone_flux', { layer: 'entreprises', place: 'département de la Lune' })],
    }),
    chatReply({ role: 'assistant', content: 'Le département de la Lune n’existe pas dans le référentiel officiel : aucune carte n’est cadrée.' }),
  ], ({ target }) => {
    if (target.includes('geo.api.gouv.fr/departements')) return jsonRes([]);
    if (target.includes('geo.api.gouv.fr')) return jsonRes([{ label: 'Rue du Département 75018 Paris', score: 0.44, type: 'street', lat: 48.89, lon: 2.35 }]);
    return null;
  });
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'département de la Lune' }],
    context: {},
    enabledTools: ['atlas_zone_flux'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tool = events.find((entry) => entry.event === 'tool').data.result;
  assert.equal(tool.ok, false);
  assert.equal(tool.code, 'ZONE_UNRESOLVED');
  assert.match(tool.error, /Lune/);
  assert.equal(events.filter((entry) => entry.event === 'action').length, 0);
  assert.equal(events.filter((entry) => entry.event === 'tool_call').length, 1);
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(/Too many subrequests/i.test(events.map((entry) => JSON.stringify(entry.data)).join(' ')), false);
});

test('étape 54 — entreprises partielles : repli INSEE SIRENE complet avec sourceBlocked SOURCE_PARTIELLE', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p1', 'atlas_zone_flux', { layer: 'entreprises', bbox: '1.7043,49.0709,3.1395,49.7555' })],
    }),
    chatReply({ role: 'assistant', content: 'Repli INSEE SIRENE : 544 717 établissements géolocalisés dans l’Oise.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const loopback = {
    async fetch() {
      return jsonRes({
        ok: true, layer: 'entreprises', layerId: 'fr-entreprises', bbox: [1.7043, 49.0709, 3.1395, 49.7555],
        objects: 25, objectsRead: 25, matched: 10000, placed: 25, pages: 1, done: false, complete: false,
        nextPage: 2, chunked: true, features: [],
      });
    },
  };
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Prépare une mission de prospection des entreprises de l’Oise' }],
    context: {},
    enabledTools: ['atlas_zone_flux'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' }, { exports: { AtlasSiteLoopback: loopback } });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tool = events.find((entry) => entry.event === 'tool').data.result;
  assert.equal(tool.ok, true);
  assert.equal(tool.fallback, true);
  assert.equal(tool.code, 'SOURCE_ALTERNATIVE');
  assert.equal(tool.layerId, 'ouv-fr-entreprises-sirene');
  assert.equal(tool.objectsRead, 544717);
  assert.equal(tool.matched, 544717);
  assert.equal(tool.sourceBlocked.code, 'SOURCE_PARTIELLE');
  assert.match(tool.note, /Lecture partielle/);
  assert.equal(events.filter((entry) => entry.event === 'action').length, 1);
  assert.equal(events.filter((entry) => entry.event === 'action')[0].data.layerId, 'ouv-fr-entreprises-sirene');
  assert.equal(events[events.length - 1].data.ok, true);
});

test('étape 54 — front zone-flux entreprises : 503 amont absorbé en 200 INSEE SIRENE', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => jsonRes({ ok: false, error: 'Service amont indisponible' }, 503));
  const response = await worker.fetch(
    req('/api/atlas/zone-flux?layer=entreprises&bbox=1.7043,49.0709,3.1395,49.7555&zoom=500'),
    assetEnv(),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.fallback, true);
  assert.equal(body.code, 'SOURCE_ALTERNATIVE');
  assert.equal(body.layerId, 'ouv-fr-entreprises-sirene');
  assert.equal(body.objectsRead, 544717);
  assert.equal(body.matched, 544717);
  assert.equal(body.done, true);
  assert.equal(body.nextPage, null);
  assert.ok(Array.isArray(body.features) && body.features.length > 0);
  assert.ok(body.features[0].lat != null && body.features[0].lon != null);
  assert.equal(body.sourceBlocked.status, 503);
});

test('étape 54 — atlas_zone_referentials n’est plus bloqué par WORKER_BUDGET après saturation', async (t) => {
  let n = 0;
  const chat = chatHandler(({ target }) => {
    if (/\/chat\/completions/.test(target)) {
      n += 1;
      if (n <= 10) return chatReply({ role: 'assistant', content: null, tool_calls: [toolCall(`b${n}a`, 'atlas_geocode', { q: `Lieu ${n}a` }), toolCall(`b${n}b`, 'atlas_geocode', { q: `Lieu ${n}b` })] });
      if (n === 11) return chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('r1', 'atlas_zone_referentials', { name: 'naf' })] });
      return chatReply({ role: 'assistant', content: 'Conclusion avec les résultats déjà vérifiés.' });
    }
    return jsonRes({ ok: false, error: 'Service indisponible pour le test.' }, 503);
  });
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'analyse les couches entreprises' }],
    context: {},
    enabledTools: ['atlas_geocode', 'atlas_zone_referentials'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const toolEvents = events.filter((entry) => entry.event === 'tool');
  const tools = toolEvents.map((entry) => entry.data.result);
  assert.ok(tools.some((result) => result.code === 'WORKER_BUDGET'), 'le budget reste actif pour les autres outils');
  const refEvent = toolEvents.find((entry) => entry.data.name === 'atlas_zone_referentials');
  assert.ok(refEvent, 'le référentiel a été exécuté');
  assert.notEqual(refEvent.data.result.code, 'WORKER_BUDGET', 'atlas_zone_referentials ne renvoie plus WORKER_BUDGET');
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
});

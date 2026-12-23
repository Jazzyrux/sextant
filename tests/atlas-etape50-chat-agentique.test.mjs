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

test('étape 50 — plan visible, budget exposé dans meta, observation vérifiée et conclusion', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p1', 'atlas_plan', {
        objectif: 'Lister les couches réelles',
        steps: ['Chercher les couches utiles', 'Lister les couches réelles'],
      })],
    }),
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('l1', 'atlas_list_layers', {})],
    }),
    chatReply({ role: 'assistant', content: 'Deux étapes vérifiées : plan posé, couches listées.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Prépare une mission de prospection des entreprises de l’Oise' }],
    context: {},
    enabledTools: ['atlas_plan', 'atlas_list_layers'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());

  const meta = events.find((entry) => entry.event === 'meta').data;
  assert.equal(meta.agent.mode, 'agent');
  assert.equal(meta.agent.maxPasses, 12);
  assert.equal(meta.agent.maxMs, 90000);
  assert.equal(meta.agent.toolTimeoutMs, 20000);
  assert.equal(meta.agent.toolTimeoutMsWfs, 45000);
  assert.equal(meta.agent.plan, true);
  assert.equal(meta.agent.verification, true);
  assert.equal(meta.maxPasses, 12);
  assert.equal(meta.maxMs, 90000);

  const passes = events.filter((entry) => entry.event === 'pass').map((entry) => entry.data);
  assert.deepEqual(passes.map((entry) => entry.pass), [1, 2, 3]);
  assert.ok(passes.every((entry) => entry.maxPasses === 12));
  assert.equal(passes[1].phase, 'observation');
  assert.equal(passes[1].observed, 1);

  const plans = events.filter((entry) => entry.event === 'plan').map((entry) => entry.data);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].revision, 1);
  assert.equal(plans[0].objectif, 'Lister les couches réelles');
  assert.deepEqual(plans[0].steps, ['Chercher les couches utiles', 'Lister les couches réelles']);

  const verifications = events.filter((entry) => entry.event === 'verification').map((entry) => entry.data);
  assert.equal(verifications.length, 2);
  assert.equal(verifications[0].name, 'atlas_plan');
  assert.equal(verifications[0].ok, true);
  assert.equal(verifications[1].name, 'atlas_list_layers');
  assert.equal(verifications[1].ok, true);
  assert.ok(verifications[1].checks.includes('outil ok'));

  const firstCall = chat.calls[0].body;
  const prompt = firstCall.messages.find((message) => message.role === 'system').content;
  assert.match(prompt, /mode agent/i);
  assert.match(prompt, /atlas_plan/);
  assert.match(prompt, /plusieurs passes/i);
  assert.match(prompt, /vérifie/i);
  assert.deepEqual(firstCall.tools.map((tool) => tool.function.name), ['atlas_plan', 'atlas_list_layers']);
  assert.deepEqual(firstCall.tool_choice, { type: 'function', function: { name: 'atlas_plan' } });
  const secondCall = chat.calls[1].body;
  assert.ok(secondCall.messages.some((message) => message.role === 'system' && /Observation outil vérifiée \(passe 1\)/.test(message.content)));

  const done = events[events.length - 1];
  assert.equal(done.event, 'done');
  assert.equal(done.data.ok, true);
  assert.equal(done.data.passes, 3);
  assert.equal(done.data.maxPasses, 12);
  assert.equal(done.data.plan.revision, 1);
  assert.equal(done.data.planRevisions, 1);
});

test('étape 50 — mission multi-passes : au-delà de 6 tours, objectif atteint en 9 passes', async (t) => {
  const sequence = [];
  for (let index = 0; index < 8; index += 1) {
    sequence.push(chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall(`m${index + 1}`, 'atlas_list_layers', {})],
    }));
  }
  sequence.push(chatReply({ role: 'assistant', content: 'Mission terminée après plusieurs passes vérifiées.' }));
  const chat = chatHandler(sequence);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Prépare une mission de prospection des entreprises de l’Oise : trouve les couches utiles, charge-les et dis-moi ce qu’il y a' }],
    context: {},
    enabledTools: ['atlas_list_layers'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  assert.equal(chat.calls.length, 9);
  assert.equal(events.filter((entry) => entry.event === 'tool_call').length, 8);
  assert.equal(events.filter((entry) => entry.event === 'tool').length, 8);
  assert.equal(events.filter((entry) => entry.event === 'verification').length, 8);
  const passes = events.filter((entry) => entry.event === 'pass').map((entry) => entry.data.pass);
  assert.deepEqual(passes, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(events.find((entry) => entry.event === 'error'), undefined, 'aucun plafond à 6 tours');
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(done.data.passes, 9);
  assert.equal(done.data.maxPasses, 12);
});

test('étape 50 — révision du plan, vérification d’un blocage et arrêt propre sur impasse nommée', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p1', 'atlas_plan', { steps: ['Lire la couche demandée', 'Répondre avec les chiffres'] })],
    }),
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('e1', 'atlas_read_layer', {})],
    }),
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p2', 'atlas_plan', {
        steps: ['Constater que la couche ne peut pas être lue', 'Proposer de chercher la bonne couche'],
        raison: 'La lecture a échoué faute de couche valide',
      })],
    }),
    chatReply({ role: 'assistant', content: 'Impasse nommée : la couche demandée n’a pas pu être lue. Proposez une recherche de couche.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Lis une couche inconnue' }],
    context: {},
    enabledTools: ['atlas_plan', 'atlas_read_layer'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const plans = events.filter((entry) => entry.event === 'plan').map((entry) => entry.data);
  assert.equal(plans.length, 2);
  assert.equal(plans[0].revision, 1);
  assert.equal(plans[1].revision, 2);
  assert.equal(plans[1].reason, 'La lecture a échoué faute de couche valide');
  assert.equal(plans[1].steps.length, 2);

  const verifications = events.filter((entry) => entry.event === 'verification').map((entry) => entry.data);
  const failed = verifications.find((entry) => entry.name === 'atlas_read_layer');
  assert.ok(failed);
  assert.equal(failed.ok, false);
  assert.ok(failed.blockers.length >= 1);
  assert.ok(failed.checks.some((check) => check.startsWith('blocage:')));

  const observation = chat.calls[2].body.messages.find((message) => message.role === 'system' && /Observation outil vérifiée \(passe 2\)/.test(message.content));
  assert.ok(observation, 'l’observation vérifiée est transmise au modèle');
  assert.match(observation.content, /blocage/i);

  const deltas = events.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
  assert.match(deltas, /Impasse nommée/);
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(done.data.passes, 4);
  assert.equal(done.data.planRevisions, 2);
  assert.equal(done.data.plan.steps[0], 'Constater que la couche ne peut pas être lue');
});

test('étape 50 — plan garanti pour une demande carte : repli si le fournisseur ignore tool_choice', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('s1', 'atlas_search_layers', { q: 'routes' })],
    }),
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p1', 'atlas_plan', { objectif: 'Afficher les routes', steps: ['Chercher la couche réelle', 'Lire la zone et vérifier'] })],
    }),
    chatReply({ role: 'assistant', content: 'Routes des Landes affichées, 1 action carte.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'affiche les routes du département des Landes' }],
    context: {},
    enabledTools: ['atlas_plan', 'atlas_search_layers'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  assert.equal(chat.calls.length, 3);
  assert.deepEqual(chat.calls[0].body.tool_choice, { type: 'function', function: { name: 'atlas_plan' } });
  assert.deepEqual(chat.calls[1].body.tools.map((tool) => tool.function.name), ['atlas_plan']);
  assert.deepEqual(chat.calls[1].body.tool_choice, { type: 'function', function: { name: 'atlas_plan' } });
  const calls = events.filter((entry) => entry.event === 'tool_call').map((entry) => entry.data.name);
  assert.deepEqual(calls, ['atlas_plan', 'atlas_search_layers']);
  assert.equal(events.filter((entry) => entry.event === 'plan').length, 1);
  assert.equal(events.find((entry) => entry.event === 'plan').data.revision, 1);
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(done.data.passes, 2);
  assert.equal(done.data.plan.revision, 1);
});

test('étape 50 — « bonjour » reste direct et rapide, sans plan ni outil', async (t) => {
  const chat = chatHandler([chatReply({ role: 'assistant', content: 'Bonjour ! Posez-moi une demande géographique.' })]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'bonjour' }],
    context: {},
    enabledTools: ['atlas_plan', 'atlas_list_layers'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  assert.equal(chat.calls.length, 1);
  assert.equal(chat.calls[0].body.tool_choice, 'auto');
  assert.equal(events.filter((entry) => entry.event === 'plan').length, 0);
  assert.equal(events.filter((entry) => entry.event === 'tool_call').length, 0);
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(done.data.passes, 1);
});

test('étape 50 — budget de sous-requêtes : les outils s’arrêtent proprement avant la limite Worker', async (t) => {
  let n = 0;
  const chat = chatHandler(({ target }) => {
    if (/\/chat\/completions/.test(target)) {
      n += 1;
      if (n <= 11) return chatReply({ role: 'assistant', content: null, tool_calls: [toolCall(`b${n}a`, 'atlas_geocode', { q: `Lieu ${n}a` }), toolCall(`b${n}b`, 'atlas_geocode', { q: `Lieu ${n}b` })] });
      return chatReply({ role: 'assistant', content: 'Conclusion avec les résultats déjà vérifiés.' });
    }
    // Chaque géocodage consomme une sous-requête suivie par le budget.
    return jsonRes({ ok: false, error: 'Service de géocodage indisponible pour le test.' }, 503);
  });
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'analyse les couches entreprises' }],
    context: {},
    enabledTools: ['atlas_geocode'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tools = events.filter((entry) => entry.event === 'tool').map((entry) => entry.data.result);
  assert.ok(tools.some((result) => result.code === 'WORKER_BUDGET'), 'budget de sous-requêtes exposé comme blocage propre');
  assert.ok(tools[0].code !== 'WORKER_BUDGET', 'le premier outil a tenté sa lecture avant le budget');
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.ok(done.data.passes <= 12);
  assert.equal(/Too many subrequests/i.test(events.map((entry) => JSON.stringify(entry.data)).join(' ')), false);
});

test('étape 50 — plan refusé si moins de 2 étapes, sans casser la boucle', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('p1', 'atlas_plan', { steps: ['Une seule étape'] })],
    }),
    chatReply({ role: 'assistant', content: 'Plan corrigé demandé.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Plan' }],
    context: {},
    enabledTools: ['atlas_plan'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tools = events.filter((entry) => entry.event === 'tool');
  assert.equal(tools[0].data.result.ok, false);
  assert.equal(tools[0].data.result.code, 'INVALID_ARGS');
  assert.equal(events.filter((entry) => entry.event === 'plan').length, 0);
  assert.equal(events[events.length - 1].data.ok, true);
});

test('étape 51 — entreprises saturées : repli automatique INSEE SIRENE avec chiffres réels', async (t) => {
  const chat = chatHandler([
    chatReply({
      role: 'assistant', content: null,
      tool_calls: [toolCall('z1', 'atlas_zone_flux', { layer: 'entreprises', bbox: '1.7043,49.0709,3.1395,49.7555' })],
    }),
    chatReply({ role: 'assistant', content: 'Repli INSEE SIRENE : 544 717 établissements géolocalisés dans la zone Oise.' }),
  ]);
  t.mock.method(globalThis, 'fetch', chat.fetch);
  const loopback = {
    async fetch() {
      return jsonRes({
        ok: false, code: 'SOURCE_SATUREE', saturated: true, transitoire: false,
        error: 'Source saturée, réessai dans 2 s · objets déjà lus 0',
        objectsRead: 0, matched: null, retryAfterSeconds: 2,
        layer: 'entreprises', layerId: 'fr-entreprises', bbox: [1.7043, 49.0709, 3.1395, 49.7555],
      }, 503);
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
  assert.ok(tool.zonesTotal > 0 && tool.cellsTotal > 0);
  assert.ok(tool.echantillonZones.length > 0);
  assert.equal(tool.sourceBlocked.code, 'SOURCE_SATUREE');
  const verification = events.find((entry) => entry.event === 'verification').data;
  assert.equal(verification.ok, true);
  assert.equal(verification.blockers.length, 0);
  assert.equal(verification.counters.objectsRead, 544717);
  assert.equal(verification.action.layerId, 'ouv-fr-entreprises-sirene');
  const actions = events.filter((entry) => entry.event === 'action');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].data.layerId, 'ouv-fr-entreprises-sirene');
  const observation = chat.calls[1].body.messages.find((message) => message.role === 'system' && /Observation outil vérifiée \(passe 1\)/.test(message.content));
  assert.match(observation.content, /544717/);
  const done = events[events.length - 1];
  assert.equal(done.data.ok, true);
  assert.equal(/Too many subrequests/i.test(events.map((entry) => JSON.stringify(entry.data)).join(' ')), false);
});

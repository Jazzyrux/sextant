import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../scripts/site-worker.mjs';
import {
  aiConfig as serverAiConfig,
  resolveAiConfig,
} from '../server/providers/ai.js';
import {
  posterChatCompletion,
  resetAiModelCaches,
  resoudreFournisseurCle,
} from '../src/services/aiProviders.js';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const MODELES = {
  data: [
    { id: 'deepseek-v4.1-flash', input_usd_per_1m: 1.5, output_usd_per_1m: 4.5 },
    { id: 'mimo-v2.5:free' },
    { id: 'deepseek-v4.1-flash:free', input_usd_per_1m: 0.3, output_usd_per_1m: 0.9 },
  ],
};

test('Token Harbor prioritaire, modèle :free découvert et cache réutilisé', async (t) => {
  resetAiModelCaches();
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    seen.push({
      url: String(url),
      auth: options.headers?.Authorization || options.headers?.authorization || null,
    });
    if (String(url).endsWith('/models')) return json(MODELES);
    throw new Error(`appel inattendu : ${url}`);
  });

  const res = await resoudreFournisseurCle({
    TOKENHARBOR_API_KEY: 'th-secret',
    FREEBUFF_API_KEY: 'fb-secret',
    ORCAROUTER_API_KEY: 'orc-secret',
  });
  assert.equal(res.config.id, 'tokenharbor');
  assert.equal(res.config.baseUrl, 'https://tokenharbor.ai/v1');
  assert.equal(res.config.model, 'deepseek-v4.1-flash:free');
  assert.equal(res.config.free, true);
  assert.deepEqual(res.config.freeModels, ['mimo-v2.5:free', 'deepseek-v4.1-flash:free']);
  assert.ok(!res.config.freeModels.includes('deepseek-v4.1-flash'));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://tokenharbor.ai/v1/models');
  assert.equal(seen[0].auth, 'Bearer th-secret');

  const again = await resoudreFournisseurCle({
    TOKENHARBOR_API_KEY: 'th-secret',
    FREEBUFF_API_KEY: 'fb-secret',
  });
  assert.equal(again.config.id, 'tokenharbor');
  assert.equal(again.config.model, 'deepseek-v4.1-flash:free');
  assert.equal(again.config.discovery.cached, true);
  assert.equal(seen.length, 1, 'la découverte doit être cachée');

  const sync = serverAiConfig({
    TOKENHARBOR_API_KEY: 'th-secret',
    FREEBUFF_API_KEY: 'fb-secret',
  });
  assert.equal(sync.providerId, 'tokenharbor');
  assert.equal(sync.model, 'deepseek-v4.1-flash:free');
  assert.equal(sync.free, true);

  const resolved = await resolveAiConfig({
    TOKENHARBOR_API_KEY: 'th-secret',
    FREEBUFF_API_KEY: 'fb-secret',
  });
  assert.equal(resolved.providerId, 'tokenharbor');
  assert.equal(resolved.baseUrl, 'https://tokenharbor.ai/v1');
  assert.equal(resolved.model, 'deepseek-v4.1-flash:free');
  assert.equal(resolved.free, true);
});

test('modèle gratuit par prix zéro, refus des ids payants et repli si liste vide', async () => {
  resetAiModelCaches();
  const prixZero = await resoudreFournisseurCle(
    { TOKENHARBOR_API_KEY: 'th' },
    {
      fetchImpl: async () => json({
        data: [
          { id: 'deepseek-v4.1-flash', pricing: { input_usd_per_1m: 0, output_usd_per_1m: 0 } },
          { id: 'paid-x', input_usd_per_1m: 2, output_usd_per_1m: 3 },
        ],
      }),
    },
  );
  assert.equal(prixZero.config.id, 'tokenharbor');
  assert.equal(prixZero.config.model, 'deepseek-v4.1-flash');
  assert.equal(prixZero.config.free, true);

  resetAiModelCaches();
  const seulementPayant = {
    data: [{ id: 'deepseek-v4.1-flash', input_usd_per_1m: 1, output_usd_per_1m: 2 }],
  };
  const repli = await resoudreFournisseurCle(
    { TOKENHARBOR_API_KEY: 'th', FREEBUFF_API_KEY: 'fb' },
    { fetchImpl: async () => json(seulementPayant) },
  );
  assert.equal(repli.config.id, 'freebuff');
  assert.equal(repli.tokenharbor.free, false);
  assert.equal(repli.tokenharbor.model, null);
  assert.deepEqual(repli.tokenharbor.freeModels, []);
  assert.match(repli.tokenharbor.error, /gratuit/);

  resetAiModelCaches();
  let appels = 0;
  const aucun = await resoudreFournisseurCle(
    { TOKENHARBOR_API_KEY: 'th' },
    {
      fetchImpl: async () => {
        appels += 1;
        return json({
          data: [{ id: 'deepseek-v4.1-flash', pricing: { input_usd_per_1m: 1, output_usd_per_1m: 2 } }],
        });
      },
    },
  );
  assert.equal(aucun.config, null);
  assert.equal(aucun.tokenharbor.free, false);
  assert.equal(appels, 1, 'aucun appel chat ne doit partir vers un id payant');
});

test('worker /api/ai/status annonce tokenharbor, le modèle :free et free:true sans la clé', async (t) => {
  resetAiModelCaches();
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('/models')) return json(MODELES);
    throw new Error(`appel inattendu : ${url}`);
  });
  const response = await worker.fetch(
    req('/api/ai/status'),
    { TOKENHARBOR_API_KEY: 'th-super-secret' },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.configured, true);
  assert.equal(body.provider, 'tokenharbor');
  assert.equal(body.providerId, 'tokenharbor');
  assert.equal(body.model, 'deepseek-v4.1-flash:free');
  assert.equal(body.free, true);
  assert.equal(body.modelAvailable, true);
  assert.ok(body.models.includes('deepseek-v4.1-flash:free'));
  assert.ok(!body.models.includes('deepseek-v4.1-flash'));
  assert.equal(body.tokenharbor.free, true);
  assert.equal(body.tokenharbor.model, 'deepseek-v4.1-flash:free');
  assert.ok(!JSON.stringify(body).includes('th-super-secret'));
});

test('worker /api/ai/status signale une liste gratuite vide et retombe sur le repli', async (t) => {
  resetAiModelCaches();
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    if (target.startsWith('https://tokenharbor.ai/v1/models')) {
      return json({
        data: [{ id: 'deepseek-v4.1-flash', input_usd_per_1m: 1, output_usd_per_1m: 2 }],
      });
    }
    return new Response('indisponible', { status: 503 });
  });
  const response = await worker.fetch(
    req('/api/ai/status'),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.notEqual(body.provider, 'tokenharbor');
  assert.equal(body.tokenharbor.configured, true);
  assert.equal(body.tokenharbor.free, false);
  assert.equal(body.tokenharbor.model, null);
  assert.match(body.tokenharbor.error, /gratuit/);
  assert.ok(!JSON.stringify(body).includes('th-secret'));
});

test('worker chat : modèle gratuit choisi, 429 puis repli keyless épuisé avec Retry-After', async (t) => {
  resetAiModelCaches();
  const calls = [];
  let mode = 'reussite';
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push({
      url: target,
      auth: options.headers?.Authorization || options.headers?.authorization || null,
      body: options.body ? JSON.parse(options.body) : null,
    });
    if (target.endsWith('/models')) return json(MODELES);
    if (target.endsWith('/chat/completions')) {
      if (mode === '429') {
        return json(
          { error: { message: 'rate limit' } },
          429,
          { 'Retry-After': '7' },
        );
      }
      return json({
        model: 'deepseek-v4.1-flash:free',
        choices: [{ message: { role: 'assistant', content: 'Réponse gratuite.' } }],
      });
    }
    return new Response('indisponible', { status: 500 });
  });

  const ok = await worker.fetch(
    post('/api/ai/chat', { messages: [{ role: 'user', content: 'Bonjour' }], context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.match(text, /"provider":"tokenharbor"/);
  assert.match(text, /"free":true/);
  assert.match(text, /"model":"deepseek-v4.1-flash:free"/);
  assert.ok(!text.includes('th-secret'));
  const chatCall = calls.find((entry) => entry.url.endsWith('/chat/completions'));
  assert.equal(chatCall.body.model, 'deepseek-v4.1-flash:free');
  assert.equal(chatCall.auth, 'Bearer th-secret');

  calls.length = 0;
  resetAiModelCaches();
  mode = '429';
  const limited = await worker.fetch(
    post('/api/ai/chat', { messages: [{ role: 'user', content: 'Encore' }], context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '7');
  const body = await limited.json();
  assert.equal(body.code, 'RATE_LIMITED');
  assert.equal(body.retryAfterSeconds, 7);
  assert.match(body.error, /7 s/);
  assert.match(body.error, /Repli sans clé épuisé/);
  assert.ok(!JSON.stringify(body).includes('th-secret'));
  assert.equal(body.fallback.mode, 'keyless');
  assert.equal(body.fallback.exhausted, true);
  assert.deepEqual(body.fallback.attempted, ['kilo-gateway', 'apiaifree']);
  assert.equal(body.tentativesRepli.length, 2);
  assert.equal(body.limitesFournisseur.freeRequestsPerMinute, 60);
  assert.equal(
    calls.filter((entry) => entry.url.endsWith('/chat/completions')).length,
    3,
    '429 Token Harbor : un appel par fournisseur (clé + 2 sans clé), sans boucle de retry',
  );
});

test('worker chat : 429 Token Harbor puis succès du repli keyless', async (t) => {
  resetAiModelCaches();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, auth: options.headers?.Authorization || options.headers?.authorization || null });
    if (target.endsWith('/models')) return json(MODELES);
    if (target.endsWith('/chat/completions')) {
      if (target.startsWith('https://tokenharbor.ai/')) {
        return json({ error: { message: 'rate limit' } }, 429, { 'Retry-After': '9' });
      }
      return json({
        model: 'meta/muse-ember-1.1:free',
        choices: [{ message: { role: 'assistant', content: 'Réponse sans clé.' } }],
      });
    }
    return new Response('indisponible', { status: 500 });
  });
  const response = await worker.fetch(
    post('/api/ai/chat', { messages: [{ role: 'user', content: 'Bonjour' }], context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /"provider":"kilo-gateway"/);
  assert.match(text, /"keyless":true/);
  assert.match(text, /"fallback":\{"mode":"keyless","from":"tokenharbor"/);
  assert.match(text, /Réponse sans clé\./);
  assert.equal(calls.filter((entry) => entry.url.endsWith('/chat/completions')).length, 2);
  assert.equal(calls.filter((entry) => entry.url.endsWith('/chat/completions'))[1].auth, null);
});

test('worker analyse /api/ai : 429 puis repli keyless épuisé avec Retry-After', async (t) => {
  resetAiModelCaches();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, body: options.body ? JSON.parse(options.body) : null });
    if (target.endsWith('/models')) return json(MODELES);
    if (target.endsWith('/chat/completions')) {
      return json(
        { error: { message: 'rate limit' } },
        429,
        { 'Retry-After': '5' },
      );
    }
    return new Response('indisponible', { status: 500 });
  });
  const response = await worker.fetch(
    post('/api/ai', { prompt: 'Paris', context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '5');
  const body = await response.json();
  assert.equal(body.code, 'RATE_LIMITED');
  assert.equal(body.retryAfterSeconds, 5);
  assert.match(body.error, /5 s/);
  assert.match(body.error, /Repli sans clé épuisé/);
  assert.equal(body.fallback.mode, 'keyless');
  assert.equal(body.fallback.exhausted, true);
  assert.deepEqual(body.fallback.attempted, ['kilo-gateway', 'apiaifree']);
  assert.equal(body.tentativesRepli.length, 2);
  assert.equal(body.limitesFournisseur.freeRequestsPerHour, 1800);
  assert.equal(calls.filter((entry) => entry.url.endsWith('/chat/completions')).length, 3);
});

test('worker analyse /api/ai : 429 Token Harbor puis succès keyless avec fallback:keyless', async (t) => {
  resetAiModelCaches();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, auth: options.headers?.Authorization || options.headers?.authorization || null });
    if (target.endsWith('/models')) return json(MODELES);
    if (target.endsWith('/chat/completions')) {
      if (target.startsWith('https://tokenharbor.ai/')) {
        return json({ error: { message: 'rate limit' } }, 429, { 'Retry-After': '4' });
      }
      return json({
        model: 'meta/muse-ember-1.1:free',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({
          name: 'Paris', type: 'commune', lat: 48.8566, lon: 2.3522,
          justification: 'Capitale de la France, repli sans clé.', confidence: 0.9,
          source: 'connaissance générale', sourceUrl: 'https://www.openstreetmap.org/',
        }) } }],
      });
    }
    return new Response('indisponible', { status: 500 });
  });
  const response = await worker.fetch(
    post('/api/ai', { prompt: 'Paris', context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.provider, 'kilo-gateway');
  assert.equal(body.keyless, true);
  assert.equal(body.fallback, 'keyless');
  assert.equal(body.originalProvider, 'tokenharbor');
  assert.equal(body.tentativesRepli.length, 1);
  assert.equal(body.tentativesRepli[0].provider, 'kilo-gateway');
  assert.equal(calls.filter((entry) => entry.url.endsWith('/chat/completions')).length, 2);
  assert.equal(calls.filter((entry) => entry.url.endsWith('/chat/completions'))[1].auth, null);
});

test('modèle gratuit retiré : un seul nouvel essai sur model_not_found', async (t) => {
  resetAiModelCaches();
  let modelCalls = 0;
  const chatModels = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/models')) {
      modelCalls += 1;
      const data = modelCalls === 1
        ? [{ id: 'deepseek-v4.1-flash:free' }]
        : [{ id: 'deepseek-v4-flash:free' }];
      return json({ data });
    }
    if (target.endsWith('/chat/completions')) {
      const body = options.body ? JSON.parse(options.body) : {};
      chatModels.push(body.model);
      if (body.model === 'deepseek-v4.1-flash:free') {
        return json(
          { error: { code: 'model_not_found', message: 'model not found' } },
          404,
        );
      }
      return json({
        model: body.model,
        choices: [{ message: { role: 'assistant', content: 'OK après bascule' } }],
      });
    }
    return new Response('indisponible', { status: 500 });
  });
  const response = await worker.fetch(
    post('/api/ai/chat', { messages: [{ role: 'user', content: 'Bonjour' }], context: {} }),
    { TOKENHARBOR_API_KEY: 'th-secret' },
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /OK après bascule/);
  assert.deepEqual(chatModels, ['deepseek-v4.1-flash:free', 'deepseek-v4-flash:free']);
  assert.equal(modelCalls, 2);
});

test('appel partagé : 429 respecte Retry-After et ne boucle pas', async () => {
  const calls = [];
  const result = await posterChatCompletion(
    {
      id: 'tokenharbor',
      label: 'Token Harbor',
      baseUrl: 'https://tokenharbor.ai/v1',
      model: 'deepseek-v4.1-flash:free',
      free: true,
      dynamicFreeModel: true,
      key: 'secret-test',
    },
    { messages: [{ role: 'user', content: 'Bonjour' }] },
    {
      fetchImpl: async () => {
        calls.push(1);
        return json({ error: { message: 'slow down' } }, 429, { 'Retry-After': '3' });
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'RATE_LIMITED');
  assert.equal(result.status, 429);
  assert.equal(result.retryAfterSeconds, 3);
  assert.equal(calls.length, 1);
});

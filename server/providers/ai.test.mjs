import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_CLOUD_KEYS,
  DEFAULT_LOCAL_BASE_URL,
  aiConfig,
  isLocalEndpoint,
  probeModelServer,
} from './ai.js';
import { checkModel } from '../billing/entitlements.js';

test('an OrcaRouter key is the free cloud route: DeepSeek 4.1 Flash', () => {
  const config = aiConfig({ ORCAROUTER_API_KEY: 'orc' });
  assert.equal(config.provider, 'remote');
  assert.equal(config.providerId, 'orcarouter');
  assert.equal(config.baseUrl, 'https://api.orcarouter.ai/v1');
  assert.equal(config.model, 'deepseek/deepseek-v4.1-flash-free');
  assert.equal(config.free, true);
});

test('a Freebuff key is the owner route and wins over the capped fallbacks', () => {
  const config = aiConfig({
    FREEBUFF_API_KEY: 'fb',
    NVIDIA_API_KEY: 'nv',
    GEV_AI_MODEL: 'nvidia/nemotron-3-ultra-550b-a55b',
  });
  assert.equal(config.provider, 'remote');
  assert.equal(config.providerId, 'freebuff');
  assert.equal(config.baseUrl, 'https://freebuff.com/api/v1/paid');
  assert.equal(config.model, 'deepseek-v4.1-flash');
  assert.equal(config.free, false);
});

test('an NVIDIA key configures the NIM endpoint; the probe says if it still serves the model', () => {
  // The route used to be removed outright because that model id answered 410
  // on 2026-11-16. A key is not a promise about a catalogue, so it configures
  // the provider and `GET /api/ai/status` probes /v1/models: the verdict is
  // measured, and named, instead of an exclusion nobody can see.
  const config = aiConfig({ NVIDIA_API_KEY: 'nv' });
  assert.equal(config.configured, true);
  assert.equal(config.provider, 'remote');
  assert.equal(config.providerId, 'nvidia');
  assert.equal(config.baseUrl, 'https://integrate.api.nvidia.com/v1');
  assert.equal(config.model, 'deepseek-ai/deepseek-v4.1-flash');
  // The same key lets the operator name another model the catalogue serves.
  assert.equal(
    aiConfig({ NVIDIA_API_KEY: 'nv', GEV_AI_MODEL: 'deepseek-ai/deepseek-r1' })
      .model,
    'deepseek-ai/deepseek-r1',
  );
});

test('no key refuses: cloud model named, local inference gone', () => {
  const config = aiConfig({});
  assert.equal(config.provider, 'none');
  assert.equal(config.configured, false);
  assert.equal(config.model, 'deepseek/deepseek-v4.1-flash-free');
  assert.deepEqual(config.missing, AI_CLOUD_KEYS);
  assert.equal(config.label, 'DeepSeek V4.1 Flash (cloud)');
  assert.equal(config.note, null);
});

test('a DeepSeek key addresses the DeepSeek API, billed, last in line', () => {
  const config = aiConfig({ DEEPSEEK_API_KEY: 'ds' });
  assert.equal(config.provider, 'remote');
  assert.equal(config.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(config.model, 'deepseek-chat');
  assert.deepEqual(config.models, ['deepseek-chat']);
  assert.equal(config.free, false);
});

test('an explicit endpoint wins over every provider', () => {
  const config = aiConfig({
    GEV_AI_BASE_URL: 'https://example.test/v1',
    GEV_AI_API_KEY: 'k',
    GEV_AI_MODEL: 'deepseek-ai/deepseek-v4.1-flash',
    ORCAROUTER_API_KEY: 'orc',
  });
  assert.equal(config.provider, 'remote');
  assert.equal(config.baseUrl, 'https://example.test/v1');
  assert.equal(config.model, 'deepseek-ai/deepseek-v4.1-flash');
  assert.equal(aiConfig({ GEV_AI_MODEL: 'glm-4.5-air' }).model, 'glm-4.5-air');
});

test('local detection is about the host, not the word localhost in a path', () => {
  assert.equal(isLocalEndpoint('http://127.0.0.1:11434/v1'), true);
  assert.equal(isLocalEndpoint('http://localhost:8080/v1'), true);
  assert.equal(isLocalEndpoint('https://api.example.com/localhost'), false);
  assert.equal(isLocalEndpoint(''), false);
});

test('the free model is allowed on every plan, hosted ones stay gated', () => {
  const free = checkModel({
    planId: 'demo',
    model: 'deepseek/deepseek-v4.1-flash-free',
    freeModel: 'deepseek/deepseek-v4.1-flash-free',
  });
  assert.equal(free.ok, true);
  assert.equal(free.free, true);

  const hosted = checkModel({ planId: 'demo', model: 'gpt-4.1' });
  assert.equal(hosted.ok, false);
  assert.ok(hosted.reason.includes('n’inclut pas de modèle IA'));
});

test('probing reports a stopped server instead of pretending it works', async () => {
  const stopped = await probeModelServer(
    { baseUrl: DEFAULT_LOCAL_BASE_URL },
    {
      fetchImpl: async () => ({ ok: false, status: 503 }),
    },
  );
  assert.equal(stopped.reachable, false);
  assert.equal(stopped.error, 'HTTP 503');

  const running = await probeModelServer(
    { baseUrl: DEFAULT_LOCAL_BASE_URL },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ data: [{ id: 'qwen3:8b' }] }),
      }),
    },
  );
  assert.equal(running.reachable, true);
  assert.deepEqual(running.models, ['qwen3:8b']);

  const down = await probeModelServer(
    { baseUrl: DEFAULT_LOCAL_BASE_URL },
    {
      fetchImpl: async () => {
        throw Object.assign(new Error('connect ECONNREFUSED'), {
          code: 'ECONNREFUSED',
        });
      },
    },
  );
  assert.equal(down.reachable, false);
  assert.equal(down.error, 'ECONNREFUSED');
});

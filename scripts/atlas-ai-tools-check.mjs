#!/usr/bin/env node
/**
 * Test réel court du support `tools` chez Token Harbor.
 *
 * La clé est lue uniquement dans `TOKENHARBOR_API_KEY` (environnement ou
 * secret de projet) ; elle n'est jamais écrite ni affichée. Sans clé, le
 * script le dit et sort en code 0 avec `skipped: true`.
 *
 *   TOKENHARBOR_API_KEY=... node scripts/atlas-ai-tools-check.mjs
 */
import {
  resetAiModelCaches,
  resoudreFournisseurCle,
  posterChatCompletion,
} from '../src/services/aiProviders.js';

const key = String(process.env.TOKENHARBOR_API_KEY || '').trim();
if (!key) {
  console.log(JSON.stringify({
    skipped: true,
    reason: 'TOKENHARBOR_API_KEY absente de cet environnement',
    note: 'Un appel réel via le secret du Worker publié peut prouver le support tools (voir docs/AI-MODELS.md).',
  }));
  process.exit(0);
}

resetAiModelCaches();
const resolved = await resoudreFournisseurCle(process.env);
const config = resolved.config;
if (!config || config.id !== 'tokenharbor') {
  console.log(JSON.stringify({
    skipped: true,
    reason: 'Token Harbor non retenu (modèle gratuit absent ou /v1/models en échec)',
    tokenharbor: resolved.tokenharbor || null,
  }));
  process.exit(0);
}

const started = Date.now();
const outcome = await posterChatCompletion(
  config,
  {
    temperature: 0,
    max_tokens: 256,
    messages: [
      { role: 'system', content: 'Tu disposes d’un seul outil test_echo. Appelle-le avec message="ping" puis réponds PONG.' },
      { role: 'user', content: 'Appelle test_echo avec message="ping".' },
    ],
    tools: [{
      type: 'function',
      function: {
        name: 'test_echo',
        description: 'Rend le message reçu.',
        parameters: {
          type: 'object',
          properties: { message: { type: 'string' } },
          required: ['message'],
        },
      },
    }],
    tool_choice: 'auto',
  },
  { timeoutMs: 20_000 },
);
const elapsedMs = Date.now() - started;
if (!outcome.ok) {
  console.log(JSON.stringify({
    ok: false,
    supported: false,
    requestedModel: config.model,
    code: outcome.code || null,
    status: outcome.status ?? null,
    error: outcome.error || null,
    elapsedMs,
  }));
  process.exit(1);
}
const message = outcome.data?.choices?.[0]?.message || {};
const toolCalls = Array.isArray(message.tool_calls)
  ? message.tool_calls.map((call) => ({ id: call?.id || null, name: call?.function?.name || null, arguments: call?.function?.arguments || null }))
  : [];
console.log(JSON.stringify({
  ok: true,
  supported: toolCalls.length > 0,
  requestedModel: outcome.requestedModel,
  model: outcome.model,
  free: true,
  toolCalls,
  content: String(message.content || '').slice(0, 200),
  elapsedMs,
}));
process.exit(toolCalls.length > 0 ? 0 : 2);

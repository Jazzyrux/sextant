#!/usr/bin/env node
/**
 * Contrôle réel court du fournisseur Token Harbor (sans site publié).
 *
 * La clé est lue uniquement dans `TOKENHARBOR_API_KEY` (variable
 * d'environnement ou secret de projet). Ce script ne l'écrit jamais dans un
 * fichier, un journal ou la sortie : il affiche seulement le fournisseur, le
 * modèle gratuit sélectionné et la réponse du modèle.
 *
 *   TOKENHARBOR_API_KEY=... node scripts/atlas-ai-check.mjs
 */
import {
  resetAiModelCaches,
  resoudreFournisseurCle,
  posterChatCompletion,
} from '../src/services/aiProviders.js';

const key = String(process.env.TOKENHARBOR_API_KEY || '').trim();
if (!key) {
  console.error('TOKENHARBOR_API_KEY absente de l’environnement.');
  process.exit(1);
}

resetAiModelCaches();
const resolved = await resoudreFournisseurCle(process.env);
if (!resolved.config || resolved.config.id !== 'tokenharbor') {
  const details = resolved.tokenharbor || {};
  console.error(
    `Token Harbor non retenu : modèle gratuit=${details.model || 'aucun'} ; erreur=${details.error || 'inconnue'}`,
  );
  process.exit(1);
}
const config = resolved.config;
console.log(
  JSON.stringify({
    provider: config.id,
    baseUrl: config.baseUrl,
    model: config.model,
    free: config.free,
    freeModels: config.freeModels,
  }),
);
const result = await posterChatCompletion(
  config,
  {
    temperature: 0,
    max_tokens: 24,
    messages: [
      { role: 'user', content: 'Réponds exactement : OK ATLAS' },
    ],
  },
  { timeoutMs: 20_000 },
);
if (!result.ok) {
  console.error(
    JSON.stringify({
      ok: false,
      code: result.code || null,
      status: result.status || null,
      error: result.error || null,
    }),
  );
  process.exit(1);
}
const text = String(result.data?.choices?.[0]?.message?.content || '').trim();
console.log(
  JSON.stringify({
    ok: true,
    requestedModel: result.requestedModel,
    model: result.model,
    free: true,
    text: text.slice(0, 120),
  }),
);

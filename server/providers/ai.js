import { readRequestBodyCapped } from './common/request.js';
import { sameSiteGated } from './common/same-site.js';
import { businessBilling } from '../billing/instance.js';
import { checkModel, checkTokens } from '../billing/entitlements.js';

/**
 * `/api/ai/*` — the metered model endpoint.
 *
 * The subscriber pays per call, so the call is metered before it is made: the
 * plan decides which models are allowed and how many calls the period holds,
 * and a refusal never reaches the provider (nobody is charged for a request that
 * was not sent). The provider key stays server-side; the browser only ever sees
 * an answer and a usage line.
 *
 * The system prompt pins the model to the supplied context: this endpoint
 * summarises and reasons over numbers the app computed, it does not invent them.
 */

const MAX_BODY_BYTES = 32 * 1024;
const MAX_PROMPT = 2000;
const MAX_CONTEXT = 12_000;

const SYSTEM_PROMPT = [
  'Tu es l’analyste d’une plateforme de géomarketing B2B.',
  'Tu réponds en français, en 6 phrases maximum, à partir du contexte JSON fourni.',
  'Règles absolues :',
  '- N’invente aucun chiffre, aucune entreprise, aucune ville absente du contexte.',
  '- Quand une donnée manque, dis-le et nomme la dimension manquante.',
  '- Distingue toujours le rapporté (reported) de l’estimé (estimated).',
  '- Termine par une recommandation actionnable en une phrase.',
].join('\n');

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function jsonBody(req, res) {
  try {
    const text = (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString();
    return JSON.parse(text || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return null;
  }
}

/**
 * The model the agents run on: DeepSeek V4.1 Flash, in the cloud, on a free
 * tier.
 *
 * Providers are tried in this order, first key wins:
 *  - Freebuff     — `deepseek-v4.1-flash`, the owner's prepaid OpenAI-
 *                   compatible endpoint. It comes first when its key is set:
 *                   the station's agents are meant to run on the same model
 *                   family as the assistant, not on a capped fallback;
 *  - NVIDIA NIM   — `deepseek-ai/deepseek-v4.1-flash`, the vendor's own
 *                   catalogue. On 2026-11-16 that model id answered HTTP 410,
 *                   which is why an earlier version dropped the route outright.
 *                   That was an assumption dressed as a fact: a key may serve
 *                   the id again, or another DeepSeek. The catalogue is now
 *                   probed (`/v1/models`) and the probe — not a hard-coded
 *                   list — says whether the key still has a model to call;
 *  - OrcaRouter   — `deepseek/deepseek-v4.1-flash-free`, free tier, OpenAI-
 *                   compatible; its public /v1/models still lists the id;
 *  - DeepSeek API — `deepseek-chat`, the vendor's own endpoint, billed;
 *  - `GEV_AI_BASE_URL` always wins when set, with `GEV_AI_API_KEY`.
 *
 * One configuration for every agent: the chat, the AI enrichment and the night
 * shift's programmer all read this function. A key is not loaded per role, and
 * no role carries its own provider list.
 *
 * There is no local fallback: without a key the configuration reports
 * `configured: false` and names the keys that would fix it. Running inference
 * on the operator's machine is not a silent substitute for the cloud model.
 */
export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';
export const DEEPSEEK_MODELS = Object.freeze([
  'deepseek-chat',
  'deepseek-reasoner',
]);
export const DEEPSEEK_HOSTED_MODEL = DEEPSEEK_MODELS[0];
export const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1';
export const FREEBUFF_BASE_URL = 'https://freebuff.com/api/v1/paid';
export const FREEBUFF_DEFAULT_MODEL = 'deepseek-v4.1-flash';
/** Keys that enable the cloud model, in the order they are tried. */
export const AI_CLOUD_KEYS = Object.freeze([
  'FREEBUFF_API_KEY',
  'NVIDIA_API_KEY',
  'ORCAROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
]);

/** Cloud providers that serve DeepSeek V4.1 Flash on a free tier. */
export const AI_PROVIDERS = Object.freeze({
  freebuff: {
    id: 'freebuff',
    label: 'Freebuff',
    baseUrl: FREEBUFF_BASE_URL,
    model: FREEBUFF_DEFAULT_MODEL,
    envKey: 'FREEBUFF_API_KEY',
    modelEnv: 'FREEBUFF_MODEL',
    free: false,
  },
  nvidia: {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    model: 'deepseek-ai/deepseek-v4.1-flash',
    envKey: 'NVIDIA_API_KEY',
    free: true,
  },
  orcarouter: {
    id: 'orcarouter',
    label: 'OrcaRouter',
    baseUrl: 'https://api.orcarouter.ai/v1',
    model: 'deepseek/deepseek-v4.1-flash-free',
    envKey: 'ORCAROUTER_API_KEY',
    free: true,
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: DEEPSEEK_BASE_URL,
    model: DEEPSEEK_HOSTED_MODEL,
    envKey: 'DEEPSEEK_API_KEY',
    free: false,
  },
});

const LOCAL_HOST =
  /^(https?:\/\/)?(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])(:|\/|$)/i;

/** Whether an OpenAI-compatible endpoint is served by this machine. */
export function isLocalEndpoint(baseUrl) {
  return LOCAL_HOST.test(String(baseUrl || '').trim());
}

/**
 * Resolve the model provider from the environment.
 *
 * - a cloud key      → that provider's OpenAI-compatible endpoint;
 * - an explicit URL  → that endpoint, keyed or not (it wins over every key);
 * - neither          → `configured: false`, with the model it would use and the
 *                      keys that would enable it. A missing key is never a
 *                      reason to run inference on this machine.
 */
export function aiConfig(env = process.env) {
  const explicitBase = String(env.GEV_AI_BASE_URL || '').trim();
  const explicitModel = String(env.GEV_AI_MODEL || '').trim();
  const timeoutMs = Number(env.GEV_AI_TIMEOUT_MS) || 45_000;

  let chosen = null;
  if (explicitBase)
    chosen = {
      id: 'custom',
      label: 'Endpoint personnalisé',
      baseUrl: explicitBase,
      model: explicitModel || DEEPSEEK_HOSTED_MODEL,
      key: env.GEV_AI_API_KEY || null,
      free: false,
    };
  else {
    for (const candidate of Object.values(AI_PROVIDERS)) {
      const key = env[candidate.envKey];
      if (!key) continue;
      // Freebuff reads its own model name: `GEV_AI_MODEL` still belongs to
      // NVIDIA in existing `.env` files and must not leak across providers.
      const model =
        candidate.id === 'freebuff'
          ? String(env[candidate.modelEnv] || '').trim() || candidate.model
          : explicitModel || candidate.model;
      chosen = { ...candidate, key, model };
      break;
    }
  }

  if (chosen) {
    const baseUrl = chosen.baseUrl.replace(/\/$/, '');
    return {
      baseUrl,
      provider: isLocalEndpoint(baseUrl) ? 'local' : 'remote',
      providerId: chosen.id,
      label: chosen.label,
      model: chosen.model,
      models: [chosen.model],
      free: chosen.free,
      key: chosen.key,
      configured: true,
      timeoutMs,
    };
  }

  // No key anywhere: no model, no silent local run. The caller gets the model
  // it would use and every key that would enable it.
  return {
    baseUrl: AI_PROVIDERS.orcarouter.baseUrl,
    provider: 'none',
    providerId: 'none',
    label: 'DeepSeek V4.1 Flash (cloud)',
    model: explicitModel || AI_PROVIDERS.orcarouter.model,
    models: [],
    free: false,
    key: null,
    configured: false,
    missing: AI_CLOUD_KEYS,
    note: null,
    retired: [],
    timeoutMs,
  };
}

/**
 * Ask a model server what it serves. A local runtime may be installed but not
 * started, so this is a fact to probe, never an assumption: a stopped Ollama is
 * reported as such, with the command that fixes it.
 */
export async function probeModelServer(
  config,
  { fetchImpl = (...args) => fetch(...args), timeoutMs } = {},
) {
  if (!config?.baseUrl)
    return { reachable: false, models: [], error: 'no endpoint' };
  // A loopback model answers in milliseconds; a cloud catalogue needs a real
  // TLS handshake. Probing a remote provider on the local budget reported a
  // failure that was only our own impatience.
  const budget = timeoutMs || (isLocalEndpoint(config.baseUrl) ? 1500 : 8000);
  try {
    const response = await fetchImpl(`${config.baseUrl}/models`, {
      headers: config.key ? { Authorization: `Bearer ${config.key}` } : {},
      signal: AbortSignal.timeout(budget),
    });
    if (!response.ok)
      return {
        reachable: false,
        models: [],
        error: `HTTP ${response.status}`,
      };
    const payload = await response.json().catch(() => ({}));
    const models = Array.isArray(payload?.data)
      ? payload.data.map((entry) => entry?.id).filter(Boolean)
      : [];
    return {
      reachable: true,
      models,
      error: models.length ? null : 'aucun modèle installé',
    };
  } catch (error) {
    return {
      reachable: false,
      models: [],
      error: String(
        error?.cause?.code || error?.code || error?.message || error,
      ).slice(0, 120),
    };
  }
}

/** @returns {import('vite').Plugin} */
export function aiProxy() {
  let probeCache = null;
  async function modelProbe(config) {
    const now = Date.now();
    if (
      probeCache &&
      probeCache.baseUrl === config.baseUrl &&
      now - probeCache.at < 30_000
    )
      return probeCache.result;
    const result = await probeModelServer(config);
    probeCache = { baseUrl: config.baseUrl, at: now, result };
    return result;
  }

  const install = (server) => {
    server.middlewares.use('/api/ai', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      try {
        if (req.method === 'GET' && route === '/status') {
          const billing = businessBilling();
          const status = billing.status();
          const config = aiConfig();
          // A configured provider is probed, local or remote: "there is a key"
          // is not the same fact as "this model answers today". The answer is
          // what tells a user whose key stopped working that it stopped.
          const probe = config.configured ? await modelProbe(config) : null;
          const models = [
            ...new Set([
              config.model,
              ...(probe?.models || []),
              ...status.models,
            ]),
          ];
          return sendJson(res, 200, {
            configured: config.configured,
            baseUrl: config.baseUrl,
            provider: config.provider,
            providerId: config.providerId,
            free: config.free,
            model: config.model,
            models,
            modelAvailable: probe?.reachable
              ? probe.models.length
                ? probe.models.includes(config.model)
                : null
              : false,
            reachable: probe ? probe.reachable : false,
            hint:
              probe && !probe.reachable
                ? `Aucune réponse de ${config.baseUrl} (${probe.error}) — vérifiez la clé et le modèle ${config.model}`
                : probe &&
                    probe.models.length &&
                    !probe.models.includes(config.model)
                  ? `Le fournisseur répond mais ne sert pas ${config.model} — modèles annoncés : ${probe.models.slice(0, 8).join(', ')}`
                  : null,
            providerError: probe?.error || null,
            plan: status.plan,
            quota: status.metrics.aiCalls,
            missing: config.configured ? [] : config.missing || [],
            note: config.note || null,
          });
        }

        if (req.method === 'POST' && route === '/insight') {
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            const prompt = String(body.prompt || '')
              .slice(0, MAX_PROMPT)
              .trim();
            if (!prompt)
              return sendJson(response, 400, { error: 'Un prompt est requis' });
            const billing = businessBilling();
            const status = billing.status();
            const planId = status.plan.id;
            const config = aiConfig();
            const model = String(
              body.model ||
                (config.free ? config.model : status.models[0]) ||
                '',
            );
            if (config.provider === 'local') {
              const probe = await modelProbe(config);
              if (!probe.reachable)
                return sendJson(response, 409, {
                  error: `Aucun modèle ne répond sur ${config.baseUrl} (${probe.error}).`,
                  code: 'NEEDS_CONFIG',
                  hint: `Vérifiez le serveur et le modèle ${config.model}`,
                  providerError: probe.error,
                });
            }

            let context;
            try {
              context = JSON.stringify(body.context ?? {}).slice(
                0,
                MAX_CONTEXT,
              );
            } catch {
              return sendJson(response, 400, {
                error: 'Contexte non sérialisable',
              });
            }

            const modelVerdict = checkModel({
              planId,
              model,
              freeModel: config.free ? config.model : null,
            });
            if (!modelVerdict.ok)
              return sendJson(response, 402, {
                error: modelVerdict.reason,
                code: 'MODEL_NOT_IN_PLAN',
                upgrade: modelVerdict.upgrade,
              });

            const quota = billing.guard('aiCalls', 1);
            if (!quota.ok && quota.enforce)
              return sendJson(response, 402, {
                error: quota.reason,
                code: 'QUOTA_EXCEEDED',
                quota,
              });

            if (!config.configured)
              return sendJson(response, 409, {
                error: config.note
                  ? `${config.note} (modèle attendu : ${config.model})`
                  : `Aucune clé cloud : renseigne ${(config.missing || []).join(' ou ')} (modèle attendu : ${config.model})`,
                code: 'NEEDS_CONFIG',
                missing: config.missing || [],
                note: config.note || null,
              });

            const tokens = checkTokens({
              planId,
              usedTokens: Number(status.metrics.aiCalls.used) * 400,
              tokens: 900,
            });
            if (!tokens.ok)
              return sendJson(response, 402, {
                error: 'Budget de jetons du plan épuisé pour la période.',
                code: 'TOKEN_BUDGET',
              });

            const started = Date.now();
            let payload;
            try {
              const upstream = await fetch(
                `${config.baseUrl}/chat/completions`,
                {
                  method: 'POST',
                  headers: {
                    ...(config.key
                      ? { Authorization: `Bearer ${config.key}` }
                      : {}),
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    model,
                    temperature: 0.2,
                    max_tokens: 700,
                    messages: [
                      { role: 'system', content: SYSTEM_PROMPT },
                      {
                        role: 'user',
                        content: `Contexte JSON:\n${context}\n\nQuestion : ${prompt}`,
                      },
                    ],
                  }),
                  signal: AbortSignal.timeout(config.timeoutMs),
                },
              );
              payload = await upstream.json().catch(() => ({}));
              if (!upstream.ok)
                return sendJson(response, 502, {
                  error:
                    payload?.error?.message ||
                    `Fournisseur HTTP ${upstream.status}`,
                  code: 'PROVIDER_ERROR',
                });
            } catch (error) {
              return sendJson(response, 502, {
                error: `Fournisseur injoignable: ${String(error?.message || error).slice(0, 160)}`,
                code: 'PROVIDER_UNREACHABLE',
              });
            }

            const text = payload.choices?.[0]?.message?.content || '';
            const usage = payload.usage || {};
            // Some local runtimes omit usage. An estimate labelled as such is
            // better than a zero that would make the token budget lie.
            const estimated = usage.prompt_tokens == null;
            const promptTokens =
              usage.prompt_tokens ??
              Math.ceil(
                (SYSTEM_PROMPT.length + context.length + prompt.length) / 4,
              );
            const completionTokens =
              usage.completion_tokens ?? Math.ceil(text.length / 4);
            billing.charge('aiCalls', 1, {
              model,
              promptTokens,
              completionTokens,
            });
            return sendJson(response, 200, {
              text,
              model,
              free: config.free,
              ms: Date.now() - started,
              usage: {
                promptTokens,
                completionTokens,
                estimated,
              },
              plan: status.plan.id,
              quota: billing.guard('aiCalls', 0),
            });
          })(req, res);
        }

        return next();
      } catch (error) {
        return sendJson(res, error.status || 500, {
          error: String(error?.message || error).slice(0, 300),
          code: error.code || null,
          quota: error.quota || null,
        });
      }
    });
  };
  return {
    name: 'ai-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

import { readRequestBodyCapped } from './common/request.js';
import { sameSiteGated } from './common/same-site.js';
import { businessBilling } from '../billing/instance.js';
import { checkModel, checkTokens } from '../billing/entitlements.js';
import {
  AI_CLOUD_KEYS as SHARED_AI_CLOUD_KEYS,
  AI_DEEPSEEK_BASE_URL,
  AI_DEEPSEEK_HOSTED_MODEL,
  AI_DEEPSEEK_MODELS,
  AI_DEFAULT_LOCAL_BASE_URL,
  AI_FREEBUFF_BASE_URL,
  AI_FREEBUFF_DEFAULT_MODEL,
  AI_KEYED_PROVIDERS,
  AI_KEYLESS_PROVIDERS,
  AI_TOKENHARBOR_BASE_URL,
  AI_TOKENHARBOR_DEFAULT_MODEL,
  AI_TOKENHARBOR_LIMITS,
  configFournisseurCleSync,
  messageErreurFournisseur,
  posterChatCompletion,
  resoudreFournisseurCle,
} from '../../src/services/aiProviders.js';

export { posterChatCompletion, messageErreurFournisseur };

/**
 * Repli automatique sans clé pour `/api/ai/insight` : essaie chaque fournisseur
 * ouvert dans l'ordre (même liste que le Worker) et renvoie les tentatives
 * chiffrées pour ne jamais exposer un 429 ou un 503 nu.
 */
export async function appelerInsightSansCle(messages, { fetchImpl, timeoutMs = 12_000 } = {}) {
  const attempts = [];
  for (const entry of AI_KEYLESS_PROVIDERS) {
    const provider = {
      ...entry,
      key: null,
      baseUrl: entry.baseUrl.replace(/\/$/, ''),
      free: true,
    };
    const res = await posterChatCompletion(
      provider,
      {
        temperature: 0.2,
        max_tokens: provider.maxTokens || 700,
        ...(provider.reasoningEffort
          ? { reasoning: { effort: provider.reasoningEffort } }
          : {}),
        messages,
      },
      {
        timeoutMs: Math.min(Number(timeoutMs) || 12_000, 15_000),
        ...(fetchImpl ? { fetchImpl } : {}),
      },
    );
    const text = res.ok ? res.data?.choices?.[0]?.message?.content || '' : '';
    if (res.ok && text.trim()) {
      attempts.push({ provider: provider.id, ok: true });
      return { ok: true, provider, upstream: res, attempts };
    }
    attempts.push({
      provider: provider.id,
      ok: false,
      ...(res.ok
        ? { code: 'EMPTY_RESPONSE', error: 'réponse vide' }
        : {
            code: res.code || 'PROVIDER_ERROR',
            ...(res.status ? { status: res.status } : {}),
            error: res.error || 'échec du fournisseur sans clé',
          }),
    });
  }
  return {
    ok: false,
    attempts,
    error: attempts.at(-1)?.error || 'aucun fournisseur sans clé disponible',
  };
}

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

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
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
export const DEEPSEEK_BASE_URL = AI_DEEPSEEK_BASE_URL;
export const DEEPSEEK_MODELS = AI_DEEPSEEK_MODELS;
export const DEEPSEEK_HOSTED_MODEL = AI_DEEPSEEK_HOSTED_MODEL;
export const DEFAULT_LOCAL_BASE_URL = AI_DEFAULT_LOCAL_BASE_URL;
export const FREEBUFF_BASE_URL = AI_FREEBUFF_BASE_URL;
export const FREEBUFF_DEFAULT_MODEL = AI_FREEBUFF_DEFAULT_MODEL;
/** Keys that enable the cloud model, in the order they are tried. */
export const AI_CLOUD_KEYS = SHARED_AI_CLOUD_KEYS;

/** Cloud providers that serve DeepSeek V4.1 Flash on a free tier. */
export const AI_PROVIDERS = Object.freeze(
  Object.fromEntries(AI_KEYED_PROVIDERS.map((provider) => [provider.id, provider])),
);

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
    chosen = configFournisseurCleSync(env, { explicitModel });
  }

  if (chosen) {
    const baseUrl = chosen.baseUrl.replace(/\/$/, '');
    return {
      baseUrl,
      provider: isLocalEndpoint(baseUrl) ? 'local' : 'remote',
      providerId: chosen.id,
      label: chosen.label,
      model: chosen.model,
      models: chosen.models || [chosen.model],
      free: Boolean(chosen.free),
      key: chosen.key,
      configured: true,
      timeoutMs,
      discovery: chosen.discovery || null,
    };
  }

  // No key anywhere: no model, no silent local run. The caller gets the model
  // it would use and every key that would enable it.
  return {
    baseUrl: AI_TOKENHARBOR_BASE_URL,
    provider: 'none',
    providerId: 'none',
    label: 'DeepSeek V4.1 Flash (cloud)',
    model: explicitModel || AI_TOKENHARBOR_DEFAULT_MODEL,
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
 * Async configuration for real calls and `/api/ai/status`: Token Harbor's free
 * model is discovered from `GET /v1/models` (cached, never a paid id). If its
 * list has no free model, the next keyed provider is used.
 */
export async function resolveAiConfig(env = process.env, options = {}) {
  const explicitBase = String(env.GEV_AI_BASE_URL || '').trim();
  const explicitModel = String(options.explicitModel ?? env.GEV_AI_MODEL ?? '').trim();
  const timeoutMs = Number(env.GEV_AI_TIMEOUT_MS) || 45_000;
  if (explicitBase) {
    const baseUrl = explicitBase.replace(/\/$/, '');
    return {
      baseUrl,
      provider: isLocalEndpoint(baseUrl) ? 'local' : 'remote',
      providerId: 'custom',
      label: 'Endpoint personnalisé',
      model: explicitModel || DEEPSEEK_HOSTED_MODEL,
      models: [explicitModel || DEEPSEEK_HOSTED_MODEL],
      free: false,
      key: env.GEV_AI_API_KEY || null,
      configured: true,
      timeoutMs,
      discovery: null,
      tokenharbor: null,
    };
  }
  const res = await resoudreFournisseurCle(env, {
    ...options,
    explicitModel: explicitModel || undefined,
  });
  if (res.config) {
    const chosen = res.config;
    const baseUrl = chosen.baseUrl.replace(/\/$/, '');
    return {
      baseUrl,
      provider: isLocalEndpoint(baseUrl) ? 'local' : 'remote',
      providerId: chosen.id,
      label: chosen.label,
      model: chosen.model,
      models: chosen.freeModels?.length ? chosen.freeModels : [chosen.model],
      free: Boolean(chosen.free),
      key: chosen.key,
      configured: true,
      timeoutMs,
      discovery: chosen.discovery || null,
      tokenharbor: res.tokenharbor || null,
    };
  }
  return {
    baseUrl: AI_TOKENHARBOR_BASE_URL,
    provider: 'none',
    providerId: 'none',
    label: 'DeepSeek V4.1 Flash (cloud)',
    model: explicitModel || AI_TOKENHARBOR_DEFAULT_MODEL,
    models: [],
    free: false,
    key: null,
    configured: false,
    missing: AI_CLOUD_KEYS,
    note: res.tokenharbor?.error
      ? `Token Harbor indisponible : aucun modèle gratuit (${messageErreurFournisseur(res.tokenharbor.error)})`
      : null,
    retired: [],
    timeoutMs,
    tokenharbor: res.tokenharbor || null,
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
          const config = await resolveAiConfig();
          // A configured provider is probed, local or remote: "there is a key"
          // is not the same fact as "this model answers today". The answer is
          // what tells a user whose key stopped working that it stopped.
          const probe = config.configured
            ? config.providerId === 'tokenharbor' && config.discovery
              ? {
                  reachable: Boolean(config.discovery.reachable),
                  models: config.discovery.models || [],
                  freeModels: config.discovery.freeModels || [],
                  error: config.discovery.error || null,
                }
              : await modelProbe(config)
            : null;
          const isTokenHarbor = config.providerId === 'tokenharbor';
          const models = [
            ...new Set([
              config.model,
              ...(isTokenHarbor
                ? config.models || []
                : [...(probe?.models || []), ...status.models]),
            ].filter(Boolean)),
          ];
          return sendJson(res, 200, {
            configured: config.configured,
            baseUrl: config.baseUrl,
            provider: config.configured ? config.providerId : config.provider,
            providerId: config.providerId,
            providerType: config.provider,
            free: config.free,
            model: config.model,
            models,
            ...(config.tokenharbor
              ? {
                  tokenharbor: {
                    configured: true,
                    free: Boolean(config.tokenharbor.free),
                    model: config.tokenharbor.model || null,
                    models: config.tokenharbor.freeModels || [],
                    error: config.tokenharbor.error || null,
                  },
                }
              : {}),
            modelAvailable: probe?.reachable
              ? isTokenHarbor
                ? (config.models || []).includes(config.model)
                : probe.models.length
                  ? probe.models.includes(config.model)
                  : null
              : false,
            reachable: probe ? probe.reachable : false,
            hint:
              !config.configured && config.note
                ? config.note
                : probe && !probe.reachable
                  ? `Aucune réponse de ${config.baseUrl} (${probe.error}) — vérifiez la clé et le modèle ${config.model}`
                  : probe &&
                      probe.models.length &&
                      !(isTokenHarbor
                        ? (config.models || []).includes(config.model)
                        : probe.models.includes(config.model))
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
            const config = await resolveAiConfig();
            const model = String(
              config.providerId === 'tokenharbor'
                ? config.model
                : body.model ||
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

            const started = Date.now();
            const messages = [
              { role: 'system', content: SYSTEM_PROMPT },
              {
                role: 'user',
                content: `Contexte JSON:\n${context}\n\nQuestion : ${prompt}`,
              },
            ];
            const reponseSansCle = (repli, raison) => {
              const payload = repli.upstream.data || {};
              const text = payload.choices?.[0]?.message?.content || '';
              if (!text.trim()) return false;
              const usage = payload.usage || {};
              const estimated = usage.prompt_tokens == null;
              const promptTokens =
                usage.prompt_tokens ??
                Math.ceil((SYSTEM_PROMPT.length + context.length + prompt.length) / 4);
              const completionTokens =
                usage.completion_tokens ?? Math.ceil(text.length / 4);
              const actualModel = repli.upstream.model || repli.provider.model;
              billing.charge('aiCalls', 1, {
                model: actualModel,
                promptTokens,
                completionTokens,
              });
              sendJson(response, 200, {
                text,
                model: actualModel,
                provider: repli.provider.id,
                providerLabel: repli.provider.label,
                free: true,
                fallback: 'keyless',
                fallbackReason: raison,
                originalProvider: config.providerId,
                ms: Date.now() - started,
                usage: { promptTokens, completionTokens, estimated },
                attempts: repli.attempts,
                plan: planId,
                quota: billing.guard('aiCalls', 0),
              });
              return true;
            };

            if (!config.configured) {
              const repli = await appelerInsightSansCle(messages, {
                timeoutMs: Math.min(config.timeoutMs || 12_000, 12_000),
              });
              if (repli.ok && reponseSansCle(repli, 'aucune-cle')) return undefined;
              return sendJson(response, 409, {
                error: config.note
                  ? `${config.note} (modèle attendu : ${config.model})`
                  : `Aucune clé cloud : renseigne ${(config.missing || []).join(' ou ')} (modèle attendu : ${config.model})`,
                code: 'NEEDS_CONFIG',
                missing: config.missing || [],
                note: config.note || null,
                repliSansCle: {
                  tente: true,
                  tentatives: repli.attempts,
                  erreur: repli.error,
                },
              });
            }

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

            const providerPourAppel =
              config.providerId === 'tokenharbor'
                ? config
                : { ...config, model };
            const upstream = await posterChatCompletion(
              providerPourAppel,
              {
                temperature: 0.2,
                max_tokens: 700,
                messages,
              },
              { timeoutMs: config.timeoutMs },
            );
            if (!upstream.ok) {
              const repli = await appelerInsightSansCle(messages, {
                timeoutMs: Math.min(config.timeoutMs || 12_000, 12_000),
              });
              if (repli.ok && reponseSansCle(repli, upstream.code || 'erreur-fournisseur')) {
                return undefined;
              }
              const tentatives = Array.isArray(repli.attempts) ? repli.attempts : [];
              if (upstream.code === 'RATE_LIMITED') {
                const limites = upstream.limitesFournisseur ||
                  (config.providerId === 'tokenharbor' ? AI_TOKENHARBOR_LIMITS : null);
                return sendJson(
                  response,
                  429,
                  {
                    error: `${upstream.error || 'Limite fournisseur atteinte (HTTP 429)'} Repli sans clé épuisé : ${tentatives.map((t) => `${t.provider} (${t.error || t.code || 'échec'})`).join(' ; ') || repli.error}.`,
                    code: 'RATE_LIMITED',
                    retryAfterSeconds: upstream.retryAfterSeconds,
                    retryAfter: upstream.retryAfterSeconds,
                    provider: config.providerId,
                    ...(limites ? { limitesFournisseur: limites } : {}),
                    tentativesRepli: tentatives,
                    fallback: {
                      mode: 'keyless',
                      attempted: tentatives.map((t) => t.provider),
                      exhausted: true,
                    },
                  },
                  upstream.retryAfterSeconds != null
                    ? { 'Retry-After': String(upstream.retryAfterSeconds) }
                    : {},
                );
              }
              return sendJson(response, 502, {
                error: upstream.error || `Fournisseur HTTP ${upstream.status || '?'}`,
                code: upstream.code || 'PROVIDER_ERROR',
                provider: config.providerId,
                tentativesRepli: tentatives,
                ...(upstream.status ? { providerStatus: upstream.status } : {}),
              });
            }
            const payload = upstream.data || {};
            const actualModel = upstream.model || model;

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
              model: actualModel,
              promptTokens,
              completionTokens,
            });
            return sendJson(response, 200, {
              text,
              model: actualModel,
              provider: config.providerId,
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

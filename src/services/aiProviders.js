/**
 * Configuration et appels des fournisseurs IA à clé, partagés par le Worker
 * publié (`scripts/site-worker.mjs`) et le proxy local (`server/providers/ai.js`).
 *
 * Un seul registre de fournisseurs, une seule découverte des modèles gratuits,
 * une seule politique 429 / Retry-After et un seul nouvel essai sur
 * `model_not_found`. Aucun identifiant payant n'est jamais choisi ni appelé.
 */

export const AI_TOKENHARBOR_BASE_URL = 'https://tokenharbor.ai/v1';
export const AI_TOKENHARBOR_DEFAULT_MODEL = 'deepseek-v4.1-flash:free';
export const AI_TOKENHARBOR_ENV_KEY = 'TOKENHARBOR_API_KEY';
/**
 * Limites officielles Token Harbor (docs API rate-limits) : compte gratuit
 * 60 requêtes/minute et 1 800/heure ; un compte avec Pass ou recharge n'a pas
 * de limite RPM/h. On garde ces chiffres pour documenter et armer le repli.
 */
export const AI_TOKENHARBOR_LIMITS = Object.freeze({
  freeRequestsPerMinute: 60,
  freeRequestsPerHour: 1800,
  docsUrl: 'https://tokenharbor.ai/docs/api/rate-limits',
  paidPassNote: 'compte avec Pass ou recharge : pas de limite RPM/h selon la documentation',
});
/** Repli sans clé, identique à celui du Worker publié. */
export const AI_KEYLESS_PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'kilo-gateway',
    label: 'Kilo Gateway (sans clé)', // i18n-ignore: libellé fournisseur sans clé
    baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
    model: 'meta/muse-ember-1.1:free',
    reasoningEffort: 'low',
    maxTokens: 1200,
  }),
  Object.freeze({
    id: 'apiaifree',
    label: 'APIAIFree (sans clé)', // i18n-ignore: libellé fournisseur sans clé
    baseUrl: 'https://api.apiaifree.com/v1',
    model: 'free-ai',
  }),
]);
export const AI_DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';
export const AI_DEEPSEEK_MODELS = Object.freeze([
  'deepseek-chat',
  'deepseek-reasoner',
]);
export const AI_DEEPSEEK_HOSTED_MODEL = AI_DEEPSEEK_MODELS[0];
export const AI_DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1';
export const AI_FREEBUFF_BASE_URL = 'https://freebuff.com/api/v1/paid';
export const AI_FREEBUFF_DEFAULT_MODEL = 'deepseek-v4.1-flash';

/** Fournisseurs à clé, dans l'ordre de priorité quand une clé est posée. */
export const AI_KEYED_PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'tokenharbor',
    label: 'Token Harbor',
    baseUrl: AI_TOKENHARBOR_BASE_URL,
    model: AI_TOKENHARBOR_DEFAULT_MODEL,
    envKey: AI_TOKENHARBOR_ENV_KEY,
    free: true,
    dynamicFreeModel: true,
  }),
  Object.freeze({
    id: 'freebuff',
    label: 'Freebuff',
    baseUrl: AI_FREEBUFF_BASE_URL,
    model: AI_FREEBUFF_DEFAULT_MODEL,
    envKey: 'FREEBUFF_API_KEY',
    modelEnv: 'FREEBUFF_MODEL',
    free: false,
  }),
  Object.freeze({
    id: 'nvidia',
    label: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    model: 'deepseek-ai/deepseek-v4.1-flash',
    envKey: 'NVIDIA_API_KEY',
    free: true,
  }),
  Object.freeze({
    id: 'orcarouter',
    label: 'OrcaRouter',
    baseUrl: 'https://api.orcarouter.ai/v1',
    model: 'deepseek/deepseek-v4.1-flash-free',
    envKey: 'ORCAROUTER_API_KEY',
    free: true,
  }),
  Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
    envKey: 'OPENROUTER_API_KEY',
    free: false,
  }),
  Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: AI_DEEPSEEK_BASE_URL,
    model: AI_DEEPSEEK_HOSTED_MODEL,
    envKey: 'DEEPSEEK_API_KEY',
    free: false,
  }),
]);

/** Clés qui activent un modèle cloud, dans l'ordre d'essai. */
export const AI_CLOUD_KEYS = Object.freeze(
  AI_KEYED_PROVIDERS.map((provider) => provider.envKey),
);

const CACHE_MODELES_TTL_MS = 10 * 60 * 1000;
const CACHE_ECHEC_TTL_MS = 60 * 1000;
const CACHE_MODELES_MAX = 32;
const CACHE_MODELES = new Map();

export function resetAiModelCaches() {
  CACHE_MODELES.clear();
}

const identifiantModele = (entry) =>
  String(entry?.id ?? entry?.name ?? entry?.model ?? '').trim();

const prixZero = (value) =>
  value != null &&
  value !== '' &&
  Number.isFinite(Number(value)) &&
  Number(value) === 0;

/** Un modèle est gratuit s'il finit par `:free` ou si ses deux prix sont à 0. */
export function modeleGratuit(entry) {
  const id = identifiantModele(entry);
  if (!id) return null;
  if (/:free$/i.test(id)) return id;
  const sources = [entry, entry?.pricing, entry?.price, entry?.prices].filter(
    (source) => source && typeof source === 'object',
  );
  for (const source of sources) {
    const input = source.input_usd_per_1m ?? source.inputUsdPer1m ?? source.input_price_per_1m;
    const output = source.output_usd_per_1m ?? source.outputUsdPer1m ?? source.output_price_per_1m;
    if (prixZero(input) && prixZero(output)) return id;
  }
  return null;
}

export function extraireModeles(payload) {
  const raw = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];
  const models = [];
  const freeModels = [];
  const vus = new Set();
  for (const entry of raw) {
    const id = identifiantModele(entry);
    if (!id || vus.has(id)) continue;
    vus.add(id);
    models.push(id);
    const gratuit = modeleGratuit(entry);
    if (gratuit) freeModels.push(gratuit);
  }
  return { models, freeModels };
}

/** Préfère la famille DeepSeek V4.1 Flash, sinon le premier modèle gratuit. */
export function choisirModeleGratuit(freeModels) {
  const list = Array.isArray(freeModels) ? freeModels.filter(Boolean) : [];
  return (
    list.find((id) => /deepseek[^a-z0-9]*v?4[._-]?1[^a-z0-9]*flash/i.test(id)) ||
    list[0] ||
    null
  );
}

const cleCache = (provider) =>
  `${provider?.id || 'provider'}|${String(provider?.baseUrl || '').replace(/\/$/, '')}`;

/** Interroge `GET /v1/models` avec cache borné (10 min si réponse, 60 s si échec). */
export async function sonderModelesProvider(provider, options = {}) {
  const baseUrl = String(provider?.baseUrl || '').replace(/\/$/, '');
  if (!baseUrl) {
    return {
      reachable: false, httpStatus: null, models: [], freeModels: [], model: null,
      error: 'aucun endpoint', cached: false,
    };
  }
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(1000, Number(options.timeoutMs))
    : 8000;
  const now = typeof options.now === 'function' ? Number(options.now()) : Date.now();
  const key = cleCache(provider);
  const cached = CACHE_MODELES.get(key);
  const ttl = cached?.result?.reachable ? CACHE_MODELES_TTL_MS : CACHE_ECHEC_TTL_MS;
  if (options.force !== true && cached && now - cached.at < ttl) {
    return { ...cached.result, cached: true };
  }
  let result;
  try {
    const response = await fetchImpl(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(provider?.key ? { Authorization: `Bearer ${provider.key}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response?.ok) {
      await response?.body?.cancel?.().catch?.(() => {});
      result = {
        reachable: false, httpStatus: response?.status ?? null,
        models: [], freeModels: [], model: null,
        error: `HTTP ${response?.status ?? '?'}`,
      };
    } else {
      const payload = await response.json().catch(() => null);
      const { models, freeModels } = extraireModeles(payload);
      const model = choisirModeleGratuit(freeModels);
      result = {
        reachable: true,
        httpStatus: response.status,
        models,
        freeModels,
        model,
        error: freeModels.length ? null : 'aucun modèle gratuit annoncé',
        fetchedAt: new Date(now).toISOString(),
      };
    }
  } catch (error) {
    result = {
      reachable: false, httpStatus: null,
      models: [], freeModels: [], model: null,
      error: String(
        error?.cause?.code || error?.code || error?.message || error,
      ).slice(0, 160),
    };
  }
  CACHE_MODELES.delete(key);
  if (CACHE_MODELES.size >= CACHE_MODELES_MAX) {
    CACHE_MODELES.delete(CACHE_MODELES.keys().next().value);
  }
  CACHE_MODELES.set(key, { at: now, result });
  return { ...result, cached: false };
}

export function invaliderCacheModeles(provider) {
  CACHE_MODELES.delete(cleCache(provider));
}

export async function resoudreModeleGratuit(provider, options = {}) {
  const info = await sonderModelesProvider(provider, options);
  return {
    ok: Boolean(info.reachable && info.model),
    reachable: Boolean(info.reachable),
    model: info.model || null,
    freeModels: info.freeModels || [],
    models: info.models || [],
    error: info.error || (info.model ? null : 'aucun modèle gratuit annoncé'),
    ...(info.fetchedAt ? { fetchedAt: info.fetchedAt } : {}),
    cached: Boolean(info.cached),
  };
}

function modeleDepuisEnv(provider, env, options = {}) {
  if (provider.dynamicFreeModel) return provider.model;
  const envModel = provider.modelEnv
    ? String(env?.[provider.modelEnv] || '').trim()
    : '';
  if (provider.id === 'freebuff') return envModel || provider.model;
  return options.explicitModel || envModel || provider.model;
}

function configDepuisProvider(provider, key, model) {
  return {
    ...provider,
    key,
    model,
    models: [model],
    freeModels: provider.free ? [model] : [],
    free: Boolean(provider.free),
    discovery: null,
  };
}

/** Sélection synchrone (sans réseau), pour les lectures de configuration. */
export function configFournisseurCleSync(env = {}, options = {}) {
  for (const provider of AI_KEYED_PROVIDERS) {
    const key = String(env?.[provider.envKey] || '').trim();
    if (!key) continue;
    return configDepuisProvider(provider, key, modeleDepuisEnv(provider, env, options));
  }
  return null;
}

/**
 * Sélection asynchrone prioritaire : Token Harbor si sa clé est posée et que
 * sa liste contient un modèle gratuit ; sinon le fournisseur à clé suivant.
 * Le modèle gratuit est découvert dynamiquement via `GET /v1/models`.
 */
export async function resoudreFournisseurCle(env = {}, options = {}) {
  let tokenharbor = null;
  for (const provider of AI_KEYED_PROVIDERS) {
    const key = String(env?.[provider.envKey] || '').trim();
    if (!key) continue;
    if (provider.dynamicFreeModel) {
      const decouverte = await resoudreModeleGratuit({ ...provider, key }, options);
      tokenharbor = {
        configured: true,
        reachable: decouverte.reachable,
        free: Boolean(decouverte.ok),
        model: decouverte.model,
        models: decouverte.models,
        freeModels: decouverte.freeModels,
        error: decouverte.error,
      };
      if (!decouverte.ok) continue;
      return {
        config: {
          ...provider,
          key,
          model: decouverte.model,
          models: decouverte.freeModels.length ? decouverte.freeModels : [decouverte.model],
          freeModels: decouverte.freeModels,
          free: true,
          discovery: decouverte,
        },
        tokenharbor,
      };
    }
    const model = modeleDepuisEnv(provider, env, options);
    return { config: configDepuisProvider(provider, key, model), tokenharbor };
  }
  return { config: null, tokenharbor };
}

export function lireRetryAfter(response, now = Date.now()) {
  const header = response?.headers?.get?.('retry-after') || null;
  if (!header) return { header: null, seconds: null };
  const trimmed = String(header).trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { header: trimmed, seconds: Math.max(0, Math.ceil(Number(trimmed))) };
  }
  const date = Date.parse(trimmed);
  if (Number.isFinite(date)) {
    return {
      header: trimmed,
      seconds: Math.max(0, Math.ceil((date - Number(now)) / 1000)),
    };
  }
  return { header: trimmed, seconds: null };
}

export function estErreurModeleInconnu(status, payload, rawText = '') {
  if (![400, 404].includes(Number(status))) return false;
  const text = [
    payload?.error?.code || '',
    payload?.error?.type || '',
    payload?.error?.message || '',
    payload?.code || '',
    payload?.message || '',
    String(rawText || ''),
  ].join(' ');
  return /model[_ -]?not[_ -]?found|unknown model|no such model|invalid model|model[^.]{0,80}(?:not found|does not exist|n’existe pas|inconnu)/i.test(text);
}

export function messageErreurFournisseur(value, key = null) {
  let text = String(value?.message || value || '');
  if (key) text = text.split(String(key)).join('[clé]');
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function erreur429(provider, response, now) {
  const retry = lireRetryAfter(response, now);
  const detail =
    provider.id === 'tokenharbor'
      ? ' (compte gratuit : 60 requêtes/minute et 1 800/heure ; Pass ou recharge : pas de limite RPM/h selon la documentation Token Harbor)'
      : '';
  const message =
    retry.seconds != null
      ? `Limite ${provider.label} atteinte (HTTP 429) : réessayez dans ${retry.seconds} s${detail}.`
      : `Limite ${provider.label} atteinte (HTTP 429) : réessayez plus tard${detail}.`;
  return {
    ok: false,
    code: 'RATE_LIMITED',
    status: 429,
    error: message,
    retryAfter: retry.seconds,
    retryAfterSeconds: retry.seconds,
    retryAfterHeader: retry.header,
    ...(provider.id === 'tokenharbor' ? { limitesFournisseur: AI_TOKENHARBOR_LIMITS } : {}),
  };
}

/**
 * Appel OpenAI-compatible commun : modèle gratuit découvert, refus des ids
 * payants, 429 sans boucle de retry et un seul nouvel essai `model_not_found`.
 */
export async function posterChatCompletion(provider, payload, options = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Number(options.timeoutMs)
    : 45_000;
  const now = typeof options.now === 'function' ? Number(options.now()) : Date.now();
  let courant = provider;

  const appeler = async (candidat) => {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; SextantAtlas/1.0)',
      ...(candidat.key ? { Authorization: `Bearer ${candidat.key}` } : {}),
    };
    try {
      const response = await fetchImpl(
        `${String(candidat.baseUrl || '').replace(/\/$/, '')}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...payload, model: candidat.model }),
          signal: options.signal || AbortSignal.timeout(Math.max(500, timeoutMs)),
        },
      );
      const rawText = await response.text().catch(() => '');
      let data = null;
      try { data = rawText ? JSON.parse(rawText) : null; } catch { data = null; }
      return { response, rawText, data };
    } catch (error) {
      return { error, response: null, rawText: '', data: null };
    }
  };

  let essai = await appeler(courant);
  if (essai.error) {
    return {
      ok: false,
      code: 'PROVIDER_UNREACHABLE',
      error: messageErreurFournisseur(essai.error, courant.key),
    };
  }
  let { response, rawText, data } = essai;

  if (
    !response.ok &&
    courant.dynamicFreeModel &&
    estErreurModeleInconnu(response.status, data, rawText)
  ) {
    invaliderCacheModeles(courant);
    const nouvelle = await resoudreModeleGratuit(courant, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      now: options.now,
      force: true,
    });
    if (!nouvelle.ok || !nouvelle.model || nouvelle.model === courant.model) {
      return {
        ok: false,
        code: 'MODEL_NOT_FOUND',
        status: response.status,
        error: `Modèle gratuit ${courant.label} introuvable${nouvelle.error ? ` (${messageErreurFournisseur(nouvelle.error, courant.key)})` : ''}.`,
      };
    }
    courant = {
      ...courant,
      model: nouvelle.model,
      models: nouvelle.freeModels,
      freeModels: nouvelle.freeModels,
    };
    essai = await appeler(courant);
    if (essai.error) {
      return {
        ok: false,
        code: 'PROVIDER_UNREACHABLE',
        error: messageErreurFournisseur(essai.error, courant.key),
      };
    }
    ({ response, rawText, data } = essai);
  }

  if (response.ok) {
    return {
      ok: true,
      status: response.status,
      data,
      rawText,
      model: String(data?.model || courant.model),
      requestedModel: courant.model,
      provider: courant,
      freeModels: courant.freeModels || [],
    };
  }
  if (response.status === 429) return erreur429(courant, response, now);
  const detail =
    data?.error?.message ||
    data?.error ||
    data?.message ||
    rawText.slice(0, 160) ||
    `HTTP ${response.status}`;
  return {
    ok: false,
    code: 'PROVIDER_ERROR',
    status: response.status,
    error: messageErreurFournisseur(detail, courant.key),
  };
}

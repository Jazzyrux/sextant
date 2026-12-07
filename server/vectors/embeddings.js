/**
 * Embedding providers for the local vector store.
 *
 * The default `hash` provider is deliberately offline and deterministic. It is
 * a lexical feature-hash vector (unigrams + bigrams), useful for exact-ish
 * search without a model or a key. It is NOT a neural semantic embedding; the
 * status object says so. Set GEV_EMBEDDINGS_PROVIDER=openai to use a hosted
 * embedding model through an OpenAI-compatible /embeddings endpoint.
 *
 * No key or request header is ever returned by describe().
 */

const DEFAULT_HASH_DIMENSIONS = 384;
const MAX_INPUT_CHARS = 20_000;
const MAX_RESPONSE_CHARS = 8_000_000;
const DEFAULT_OPENAI_MODEL = 'text-embedding-3-small';

const WORD = /[\p{L}\p{N}]+/gu;

function hashToken(token) {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function tokenize(text) {
  const normalized = String(text || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  return normalized.match(WORD) || [];
}

function normalizeVector(values) {
  const vector = Array.from(values, (value) =>
    Number.isFinite(value) ? value : 0,
  );
  const norm = Math.hypot(...vector);
  return norm > 0 ? vector.map((value) => value / norm) : vector;
}

/**
 * A deterministic lexical feature-hash embedding.
 * The sign bit of each hash reduces systematic collision bias.
 */
export function hashEmbedding(
  text,
  { dimensions = DEFAULT_HASH_DIMENSIONS } = {},
) {
  const dim = Math.max(32, Math.min(4096, Math.trunc(dimensions) || 384));
  const vector = new Float64Array(dim);
  const tokens = tokenize(text);
  const features = [];
  for (let index = 0; index < tokens.length; index += 1) {
    features.push([tokens[index], 1]);
    if (index + 1 < tokens.length)
      features.push([`${tokens[index]}\u0000${tokens[index + 1]}`, 0.5]);
  }
  for (const [feature, weight] of features) {
    const hash = hashToken(feature);
    const slot = hash % dim;
    const sign = hash & 0x80000000 ? -1 : 1;
    vector[slot] += sign * weight;
  }
  return normalizeVector(vector);
}

function embeddingError(message, code = 'EMBEDDINGS_ERROR') {
  return Object.assign(new Error(message), { code });
}

export function createEmbedder({
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const provider = String(env.GEV_EMBEDDINGS_PROVIDER || 'hash')
    .trim()
    .toLowerCase();
  const dimensions = Math.max(
    32,
    Math.min(
      4096,
      Math.trunc(Number(env.GEV_EMBEDDINGS_DIM)) || DEFAULT_HASH_DIMENSIONS,
    ),
  );
  const model =
    provider === 'hash'
      ? `local-hash-${dimensions}`
      : String(env.GEV_EMBEDDINGS_MODEL || DEFAULT_OPENAI_MODEL);
  const apiKey = env.GEV_EMBEDDINGS_API_KEY || env.OPENAI_API_KEY || '';
  const baseUrl = String(
    env.GEV_EMBEDDINGS_BASE_URL || 'https://api.openai.com/v1',
  ).replace(/\/+$/, '');
  const timeoutMs = Math.max(
    1_000,
    Number(env.GEV_EMBEDDINGS_TIMEOUT_MS) || 20_000,
  );

  if (!['hash', 'openai'].includes(provider))
    throw embeddingError(
      `Provider d’embeddings inconnu : ${provider}`,
      'EMBEDDINGS_PROVIDER_UNKNOWN',
    );

  function describe() {
    return {
      provider,
      model,
      dimensions: provider === 'hash' ? dimensions : null,
      semantic: provider === 'openai',
      configured: provider === 'hash' ? true : Boolean(apiKey),
      offline: provider === 'hash',
    };
  }

  async function openAiEmbedding(text) {
    if (!apiKey)
      throw embeddingError(
        'GEV_EMBEDDINGS_API_KEY ou OPENAI_API_KEY absent pour le provider openai.',
        'EMBEDDINGS_NOT_CONFIGURED',
      );
    if (typeof fetchImpl !== 'function')
      throw embeddingError('fetch indisponible.', 'EMBEDDINGS_FETCH_MISSING');
    const url = baseUrl.endsWith('/embeddings')
      ? baseUrl
      : `${baseUrl}/embeddings`;
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, input: text }),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'manual',
      });
    } catch (error) {
      throw embeddingError(
        `Appel d’embeddings impossible : ${String(error?.message || error).slice(0, 160)}`,
      );
    }
    const raw = await response.text().catch(() => '');
    if (raw.length > MAX_RESPONSE_CHARS)
      throw embeddingError('Réponse d’embeddings trop grande.');
    if (!response.ok)
      throw embeddingError(
        `Le provider d’embeddings a refusé la requête (HTTP ${response.status}).`,
      );
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw embeddingError('Réponse d’embeddings non JSON.');
    }
    const vector = payload?.data?.[0]?.embedding;
    if (!Array.isArray(vector) || vector.length === 0)
      throw embeddingError('Réponse d’embeddings vide.');
    if (vector.some((value) => !Number.isFinite(Number(value))))
      throw embeddingError('Vecteur d’embeddings invalide.');
    return normalizeVector(vector.map(Number));
  }

  async function embed(text) {
    const value = String(text || '');
    if (!value.trim()) throw embeddingError('Texte vide.', 'EMBEDDINGS_EMPTY');
    if (value.length > MAX_INPUT_CHARS)
      throw embeddingError(
        `Texte trop long (${value.length} > ${MAX_INPUT_CHARS} caractères).`,
        'EMBEDDINGS_INPUT_TOO_LARGE',
      );
    if (provider === 'hash') return hashEmbedding(value, { dimensions });
    return openAiEmbedding(value);
  }

  return { describe, embed };
}

export { DEFAULT_HASH_DIMENSIONS, MAX_INPUT_CHARS };

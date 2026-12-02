import { createEmbedder } from './embeddings.js';
import { openVectorStore } from './store.js';
import { dataKeyStatus } from './crypto.js';

/**
 * One process-wide vector service, created lazily.
 *
 * Indexing embeds the text first, then writes one encrypted row. Search embeds
 * the query and ranks the decrypted candidates by cosine. With the default
 * hash provider this is lexical search; with `GEV_EMBEDDINGS_PROVIDER=openai`
 * it becomes semantic and spends the configured provider key.
 */

let singleton = null;

function normalizeMetadata(metadata) {
  if (metadata == null) return null;
  if (typeof metadata !== 'object' || Array.isArray(metadata))
    throw Object.assign(new Error('metadata doit être un objet.'), {
      code: 'VECTOR_METADATA_INVALID',
    });
  return metadata;
}

export function createVectorService({ env = process.env } = {}) {
  const embedder = createEmbedder({ env });
  const store = openVectorStore({ env });

  async function indexDocument(input = {}) {
    const text = String(input.text || '');
    if (!text.trim())
      throw Object.assign(new Error('text est requis.'), {
        code: 'VECTOR_TEXT_EMPTY',
      });
    const vector = await embedder.embed(text);
    const indexed = store.upsert({
      id: input.id,
      source: input.source || 'manual',
      sourceId: input.sourceId ?? null,
      title: input.title || '',
      text,
      metadata: normalizeMetadata(input.metadata),
      vector,
    });
    return {
      ...indexed,
      provider: embedder.describe().provider,
      model: embedder.describe().model,
    };
  }

  async function search(input = {}) {
    const query = String(input.query || '');
    if (!query.trim())
      throw Object.assign(new Error('query est requis.'), {
        code: 'VECTOR_QUERY_EMPTY',
      });
    const vector = await embedder.embed(query);
    return {
      query,
      provider: embedder.describe().provider,
      model: embedder.describe().model,
      results: store.search(vector, {
        limit: input.limit,
        source: input.source || null,
      }),
    };
  }

  function status() {
    return {
      encrypted: true,
      embedding: embedder.describe(),
      key: dataKeyStatus({ env }),
      store: store.stats(),
    };
  }

  return { indexDocument, search, status, close: store.close };
}

export function vectorService() {
  if (!singleton) singleton = createVectorService();
  return singleton;
}

export function closeVectorService() {
  if (!singleton) return;
  singleton.close();
  singleton = null;
}

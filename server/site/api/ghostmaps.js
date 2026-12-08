// S2 Underground GhostMaps, served by the published Worker.
//
// The Node provider watches the public repository and keeps the KMZ files on
// disk. A Worker has no watcher process and no disk, so the same catalogue rules
// run here against the same upstreams: the branch head from git's smart-HTTP ref
// advertisement (a few hundred bytes, outside GitHub's REST limit), the tree
// only when the head moved, and the bytes only when a browser asks for a
// product. A small in-memory cache holds the current edition of the products
// that were requested; nothing is invented, and a repository that cannot be
// read answers 502 with its reason.
import {
  GHOSTMAPS_MAX_FILE_BYTES,
  GHOSTMAPS_REPO,
  buildGhostMapsCatalog,
  ghostMapsRawUrl,
  parseGitRefAdvertisement,
} from '../../../src/layers/ghostMaps/catalog.js';

const PREFIX = '/api/ghostmaps';
const REPO_PATH = `${GHOSTMAPS_REPO.owner}/${GHOSTMAPS_REPO.name}`;
const USER_AGENT = 'sextant-ghostmaps/1.0';
const HEAD_TIMEOUT_MS = 15000;
const TREE_TIMEOUT_MS = 20000;
const COMMIT_TIMEOUT_MS = 10000;
const FILE_TIMEOUT_MS = 120000;
const MAX_REF_BYTES = 64 * 1024;
const MAX_TREE_BYTES = 16 * 1024 * 1024;
const MAX_COMMIT_BYTES = 2 * 1024 * 1024;
const REFRESH_FLOOR_MS = 10000;
const EVENT_STREAM_MS = 120000;
const EVENT_PING_MS = 20000;
const MAX_CACHED_FILES = 3;

export const routes = Object.freeze([
  `${PREFIX}/catalog`,
  `${PREFIX}/events`,
  `${PREFIX}/file/*`,
]);

const state = {
  commit: null,
  committedAt: null,
  message: null,
  products: [],
  checkedAt: null,
  changedAt: null,
  error: null,
};

/** KMZ bytes by version, bounded by count and by what one isolate can hold. */
const files = new Map();
let refreshing = null;
let lastAttemptAt = 0;

// GitHub's REST API is rate limited per address, and a Worker egresses from
// shared addresses: a tree read can answer 403 on a cold isolate. The last good
// catalogue is therefore kept in the edge cache, so a repository that cannot be
// re-read still serves the products it already published instead of a 502.
const SNAPSHOT_KEY = 'https://ghostmaps.internal/catalog-snapshot';
const SNAPSHOT_TTL_S = 86400;
let snapshotChecked = false;

function snapshot() {
  return {
    commit: state.commit,
    committedAt: state.committedAt,
    message: state.message,
    products: state.products,
    changedAt: state.changedAt,
    checkedAt: state.checkedAt,
    savedAt: Date.now(),
  };
}

async function readSnapshot() {
  if (snapshotChecked) return;
  snapshotChecked = true;
  try {
    const cached = await globalThis.caches?.default?.match?.(SNAPSHOT_KEY);
    if (!cached) return;
    const saved = await cached.json();
    if (state.commit || !Array.isArray(saved?.products)) return;
    if (!saved.products.length) return;
    state.commit = saved.commit ?? null;
    state.committedAt = saved.committedAt ?? null;
    state.message = saved.message ?? null;
    state.products = saved.products;
    state.changedAt = saved.changedAt ?? null;
    state.checkedAt = saved.checkedAt ?? null;
  } catch {
    // No edge cache (tests, a removed binding): the live read still runs.
  }
}

async function writeSnapshot() {
  if (!state.commit || !state.products.length) return;
  try {
    await globalThis.caches?.default?.put?.(
      SNAPSHOT_KEY,
      new Response(JSON.stringify(snapshot()), {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${SNAPSHOT_TTL_S}`,
        },
      }),
    );
  } catch {
    // Best effort: a missing cache never fails a catalogue that loaded.
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(status === 405 ? { Allow: 'GET' } : {}),
      ...headers,
    },
  });
}

function pollMs(env) {
  const seconds = Number(env?.GHOSTMAPS_POLL_SECONDS);
  if (!Number.isFinite(seconds) || seconds <= 0) return 15000;
  return Math.max(5000, Math.round(seconds * 1000));
}

function apiHeaders(env) {
  const token = String(env?.GITHUB_TOKEN || '').trim();
  return {
    accept: 'application/vnd.github+json',
    'user-agent': USER_AGENT,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function readCapped(response, cap) {
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (text.length > cap) throw new Error('upstream body too large');
    return text;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      throw new Error('upstream body too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function get(url, headers, timeoutMs, cap) {
  const response = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    throw Object.assign(new Error(`HTTP ${response.status} from ${url}`), {
      status: response.status,
    });
  }
  return readCapped(response, cap);
}

/**
 * The file list from a keyless GitHub mirror. GitHub's REST API rate limits per
 * address and a Worker egresses from shared addresses, so a 403 there must not
 * take the catalogue down: the mirror lists the same branch head with paths,
 * blob SHAs and sizes, which is all the catalogue rules need.
 */
async function readMirrorTree(head) {
  const payload = JSON.parse(
    await get(
      `https://ungh.cc/repos/${REPO_PATH}/files/${GHOSTMAPS_REPO.branch}`,
      { 'user-agent': USER_AGENT },
      TREE_TIMEOUT_MS,
      MAX_TREE_BYTES,
    ),
  );
  const files = Array.isArray(payload?.files) ? payload.files : [];
  if (!files.length) throw new Error('GhostMaps mirror listing empty');
  const sha = typeof payload?.meta?.sha === 'string' ? payload.meta.sha : head;
  if (sha !== head)
    throw new Error('GhostMaps mirror is not at the branch head');
  return files
    .filter(
      (file) =>
        typeof file?.path === 'string' &&
        typeof file?.sha === 'string' &&
        /^[0-9a-f]{40}$/.test(file.sha),
    )
    .map((file) => ({
      path: file.path,
      type: 'blob',
      sha: file.sha,
      size: Number(file.size),
    }));
}

function publicCatalog(env) {
  return {
    repo: GHOSTMAPS_REPO.url,
    branch: GHOSTMAPS_REPO.branch,
    commit: state.commit,
    committedAt: state.committedAt,
    message: state.message,
    checkedAt: state.checkedAt,
    changedAt: state.changedAt,
    pollMs: pollMs(env),
    error: state.error,
    products: state.products.map((product) => ({
      id: product.id,
      title: product.title,
      defaultOn: product.defaultOn,
      fileName: product.fileName,
      fileTitle: product.fileTitle,
      version: product.version,
      size: product.size,
      dateMs: product.dateMs,
    })),
  };
}

/** One repository check, coalesced; the head is re-read at most every 10 s. */
function refresh(env, { force = false } = {}) {
  if (refreshing) return refreshing;
  if (!force && state.commit && Date.now() - lastAttemptAt < REFRESH_FLOOR_MS)
    return Promise.resolve();
  lastAttemptAt = Date.now();
  refreshing = (async () => {
    try {
      const headText = await get(
        `${GHOSTMAPS_REPO.url}.git/info/refs?service=git-upload-pack`,
        { 'user-agent': USER_AGENT },
        HEAD_TIMEOUT_MS,
        MAX_REF_BYTES,
      );
      const head = parseGitRefAdvertisement(headText);
      if (!head) throw new Error('GhostMaps branch head not advertised');
      state.checkedAt = Date.now();
      if (head === state.commit) {
        state.error = null;
        return;
      }
      const api = `https://api.github.com/repos/${REPO_PATH}`;
      let entries;
      try {
        const tree = JSON.parse(
          await get(
            `${api}/git/trees/${head}?recursive=1`,
            apiHeaders(env),
            TREE_TIMEOUT_MS,
            MAX_TREE_BYTES,
          ),
        );
        if (!Array.isArray(tree?.tree))
          throw new Error('GhostMaps tree malformed');
        entries = tree.tree;
      } catch {
        entries = await readMirrorTree(head);
      }
      let committedAt = null;
      let message = null;
      try {
        const commit = JSON.parse(
          await get(
            `${api}/commits/${head}`,
            apiHeaders(env),
            COMMIT_TIMEOUT_MS,
            MAX_COMMIT_BYTES,
          ),
        );
        committedAt = Date.parse(commit?.commit?.committer?.date) || null;
        message = String(commit?.commit?.message || '')
          .split('\n')[0]
          .slice(0, 200);
      } catch {
        // The commit date is decoration; the tree is what matters.
      }
      const products = buildGhostMapsCatalog(entries);
      state.commit = head;
      state.committedAt = committedAt;
      state.message = message;
      state.products = products;
      state.changedAt = Date.now();
      state.error = null;
      files.clear();
      void writeSnapshot();
    } catch (failure) {
      state.error = failure?.message || String(failure);
      state.checkedAt = Date.now();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function productBytes(product, env) {
  const cached = files.get(product.version);
  if (cached) return cached;
  const response = await fetch(ghostMapsRawUrl(state.commit, product.path), {
    headers: { 'user-agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    throw Object.assign(new Error(`HTTP ${response.status} from raw URL`), {
      status: response.status,
    });
  }
  const reader = response.body?.getReader?.();
  if (!reader) throw new Error('GhostMaps file has no body');
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > GHOSTMAPS_MAX_FILE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('GhostMaps file too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  files.set(product.version, bytes);
  while (files.size > MAX_CACHED_FILES) files.delete(files.keys().next().value);
  return bytes;
}

/** The catalogue over server-sent events, closed after a bounded window. */
function events(env) {
  const encoder = new TextEncoder();
  let timer = null;
  let pinger = null;
  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          stop();
        }
      };
      const stop = () => {
        clearTimeout(timer);
        clearInterval(pinger);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      send('retry: 5000\n\n');
      send(`event: catalog\ndata: ${JSON.stringify(publicCatalog(env))}\n\n`);
      pinger = setInterval(() => send(': ping\n\n'), EVENT_PING_MS);
      timer = setTimeout(stop, EVENT_STREAM_MS);
      // A test process must not be kept alive by a stream nobody reads.
      pinger?.unref?.();
      timer?.unref?.();
    },
    cancel() {
      clearTimeout(timer);
      clearInterval(pinger);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}

export async function handle(request, url, env) {
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed' });
  const path = url.pathname.slice(PREFIX.length) || '/';
  const fileMatch = /^\/file\/([a-z0-9-]{1,40})$/.exec(path);
  if (!['/catalog', '/events'].includes(path) && !fileMatch)
    return json(404, { error: 'unknown_route' });

  if (path === '/events') {
    // The stream carries whatever the isolate knows; a catalogue that has
    // never loaded is reported as such, and the browser reconnects.
    void refresh(env);
    return events(env);
  }

  await readSnapshot();
  if (!state.commit) await refresh(env, { force: false });
  if (!state.commit) {
    return json(502, {
      error: 'ghostmaps_unavailable',
      reason: state.error || 'repository not read',
    });
  }
  if (path === '/catalog') return json(200, publicCatalog(env));

  const product = state.products.find((entry) => entry.id === fileMatch[1]);
  if (!product) return json(404, { error: 'unknown_product' });
  try {
    const bytes = await productBytes(product, env);
    const pinned = url.searchParams.get('v') === product.version;
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': 'application/vnd.google-earth.kmz',
        'content-length': String(bytes.byteLength),
        'x-ghostmaps-version': product.version,
        'cache-control': pinned
          ? 'private, max-age=31536000, immutable'
          : 'no-store',
      },
    });
  } catch (failure) {
    return json(502, {
      error: 'ghostmaps_unavailable',
      reason: failure?.message || String(failure),
    });
  }
}

/** Test seam: forget the isolate state between cases. */
export function resetForTests() {
  state.commit = null;
  state.committedAt = null;
  state.message = null;
  state.products = [];
  state.checkedAt = null;
  state.changedAt = null;
  state.error = null;
  files.clear();
  refreshing = null;
  lastAttemptAt = 0;
  snapshotChecked = false;
}

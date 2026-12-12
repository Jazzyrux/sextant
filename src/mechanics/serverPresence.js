/**
 * Whether this page is served by the Sextant application or by a host that only
 * serves the built client.
 *
 * A client-only host answers every `/api/*` with 503 and the JSON code
 * `NO_SERVER`. A source adapter turns that into `HTTP 503 <url>`, which is
 * indistinguishable from any other 503, so the store is fed by one cheap probe
 * of `/health` instead: a client-only host publishes a JSON body there, the
 * application returns the page.
 *
 * The state is a module store, not a DOM or a global: panels read it, the probe
 * writes it once, and a subscriber re-renders when the answer changes.
 */

export const NO_SERVER_CODE = 'NO_SERVER';
export const CLIENT_ONLY_SITE = 'sextant-client-only';

let presence = Object.freeze({ absent: false, reason: '' });
const listeners = new Set();
/** True once the host has answered, or once a probe gave up. */
let answered = false;
/** The one wait every panel shares while the first probe runs. */
let waiting = null;

function publish(next) {
  if (next.absent === presence.absent && next.reason === presence.reason)
    return;
  presence = Object.freeze(next);
  for (const listener of [...listeners]) {
    try {
      listener(presence);
    } catch {
      // A subscriber must not break the probe or the other subscribers.
    }
  }
}

/** True when the last answer said "client only, no API". */
export function serverIsAbsent() {
  return presence.absent;
}

/** The host's own explanation, when it published one. */
export function serverAbsenceReason() {
  return presence.reason;
}

/**
 * Subscribe to presence changes.
 * @param {(presence: {absent: boolean, reason: string}) => void} listener
 * @returns {() => void} unsubscribe
 */
export function onServerPresenceChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Record that the API is not reachable because the host serves the client
 * alone. Only an explicit answer from the host may call this.
 * @param {string} [reason]
 */
export function noteServerAbsent(reason = '') {
  answered = true;
  publish({ absent: true, reason: String(reason ?? '') });
  return true;
}

/** Record that the application server answered. */
export function noteServerPresent() {
  answered = true;
  publish({ absent: false, reason: '' });
  return true;
}

/**
 * Wait for the one probe the page runs, then read the answer.
 *
 * Every panel shares this wait: the first caller starts the probe, the others
 * join it. A panel never leaves before the host answered — it waits, then
 * reads `serverIsAbsent()`. A probe that cannot answer resolves the wait too,
 * so a broken probe never silences a panel for ever.
 * @returns {Promise<{absent: boolean, reason: string}>}
 */
export function presenceReady() {
  if (answered) return Promise.resolve(presence);
  if (!waiting) {
    waiting = probeServerPresence()
      .then(() => presence)
      .catch(() => presence)
      .finally(() => {
        waiting = null;
      });
  }
  return waiting;
}

/** Forget the answer, so a retry starts from "unknown". */
export function resetServerPresence() {
  presence = Object.freeze({ absent: false, reason: '' });
  answered = false;
  waiting = null;
  return presence;
}

/**
 * Does this JSON body come from a client-only host? Only the explicit code or
 * the known site name counts: a bare 503 or an empty body is never trusted, so
 * an ordinary server problem cannot switch the whole panel to "no server".
 * @param {unknown} payload
 */
export function serverReplyIsClientOnly(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.code === NO_SERVER_CODE) return true;
  return payload.site === CLIENT_ONLY_SITE;
}

function reasonOf(payload) {
  const text = payload?.error;
  return typeof text === 'string' && text.trim() ? text.trim() : '';
}

/**
 * Is this reply a page rather than an answer? A host that only serves the
 * built client answers `/health` with its own HTML page, in 200.
 * @param {{contentType?: string, body?: string}} reply
 */
export function serverReplyIsHtml({ contentType = '', body = '' } = {}) {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('text/html')) return true;
  const head = String(body || '')
    .trimStart()
    .slice(0, 256)
    .toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

/**
 * What a `/health` reply says: `'absent'`, `'present'` or `'unknown'`.
 *
 * The verdict rests on the reply itself, never on the status code: a static
 * host answers 200 text/html with its own page. An HTML page or the
 * `NO_SERVER` JSON means no server; any other JSON object means the server.
 * @param {{contentType?: string, body?: string}} reply
 * @returns {'absent'|'present'|'unknown'}
 */
export function classifyHealthReply({ contentType = '', body = '' } = {}) {
  if (serverReplyIsHtml({ contentType, body })) return 'absent';
  const text = String(body || '').trim();
  if (!text) return 'unknown';
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return 'unknown';
  }
  if (serverReplyIsClientOnly(payload)) return 'absent';
  if (payload && typeof payload === 'object' && !Array.isArray(payload))
    return 'present';
  return 'unknown';
}

/** The reply as text, so the verdict can look at the body, not the code. */
async function readReply(response) {
  if (!response) return null;
  const header = response.headers;
  const contentType =
    typeof header?.get === 'function' ? header.get('content-type') || '' : '';
  if (typeof response.text === 'function') {
    try {
      return { contentType, body: await response.text() };
    } catch {
      return null;
    }
  }
  if (typeof response.json === 'function') {
    try {
      return { contentType, body: JSON.stringify((await response.json()) ?? null) };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Ask the host once what it is. Never throws and never invents an answer: a
 * failed probe leaves the previous state alone, so a slow or offline network
 * does not claim the server is missing.
 *
 * @param {{fetchImpl?: Function, url?: string, timeoutMs?: number, signal?: AbortSignal}} [options]
 * @returns {Promise<{checked: boolean, absent: boolean, reason?: string}>}
 */
export async function probeServerPresence({
  fetchImpl = globalThis.fetch,
  url = '/health',
  timeoutMs = 2500,
  signal,
} = {}) {
  if (typeof fetchImpl !== 'function')
    return { checked: false, absent: presence.absent };
  // A caller that unmounts aborts the probe: the timer and the request go with
  // it, so no promise is left pending behind a closed panel.
  if (signal?.aborted) return { checked: false, absent: presence.absent };
  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  const onAbort = () => controller?.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    const reply = await readReply(response);
    const verdict = reply ? classifyHealthReply(reply) : 'unknown';
    if (verdict === 'absent') {
      let payload = null;
      try {
        payload = JSON.parse(reply.body);
      } catch {
        payload = null; // a page body carries no reason
      }
      noteServerAbsent(reasonOf(payload));
      return { checked: true, absent: true, reason: presence.reason };
    }
    if (verdict === 'present') {
      noteServerPresent();
      return { checked: true, absent: false };
    }
    return { checked: false, absent: presence.absent };
  } catch {
    return { checked: false, absent: presence.absent };
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

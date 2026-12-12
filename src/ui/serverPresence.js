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
  publish({ absent: true, reason: String(reason ?? '') });
  return true;
}

/** Record that the application server answered. */
export function noteServerPresent() {
  publish({ absent: false, reason: '' });
  return true;
}

/** Forget the answer, so a retry starts from "unknown". */
export function resetServerPresence() {
  presence = Object.freeze({ absent: false, reason: '' });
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

async function readJson(response) {
  if (!response || typeof response.json !== 'function') return null;
  try {
    return await response.json();
  } catch {
    // HTML (the Node application's own page) or an empty body: not our answer.
    return null;
  }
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
    const payload = await readJson(response);
    if (serverReplyIsClientOnly(payload)) {
      noteServerAbsent(reasonOf(payload));
      return { checked: true, absent: true, reason: presence.reason };
    }
    noteServerPresent();
    return { checked: true, absent: false };
  } catch {
    return { checked: false, absent: presence.absent };
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

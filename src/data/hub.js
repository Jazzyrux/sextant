/**
 * Client du hub de données. Sextant ne lit plus aucun fichier de données :
 * il connaît une seule dépendance, une URL.
 *
 *   window.__SEXTANT_HUB__ = 'https://hub.exemple.tld'   (injecté au déploiement)
 *   ?hub=https://...                                     (surcharge ponctuelle)
 *
 * Tous les appels sont GET sauf `queryHub` (POST /query, lecture seule).
 */

const DEFAULT_HUB = 'http://127.0.0.1:4310';

export function hubBase() {
  if (typeof window !== 'undefined') {
    const injected = window.__SEXTANT_HUB__;
    if (typeof injected === 'string' && injected)
      return injected.replace(/\/+$/, '');
    try {
      const override = new URLSearchParams(window.location.search).get('hub');
      if (override) {
        const stored = new URL(override).origin;
        window.localStorage?.setItem('sextant-hub', stored);
        return stored;
      }
      const stored = window.localStorage?.getItem('sextant-hub');
      if (stored) return stored.replace(/\/+$/, '');
    } catch {
      /* un stockage bloqué ne doit pas casser la lecture */
    }
  }
  if (typeof process !== 'undefined' && process.env?.SEXTANT_HUB_URL)
    return process.env.SEXTANT_HUB_URL.replace(/\/+$/, '');
  return DEFAULT_HUB;
}

export class HubError extends Error {
  constructor(message, { status, url } = {}) {
    super(message);
    this.name = 'HubError';
    this.status = status;
    this.url = url;
  }
}

async function request(path, options = {}) {
  const url = `${hubBase()}${path.startsWith('/') ? path : `/${path}`}`;
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      signal:
        options.signal || AbortSignal.timeout(options.timeoutMs || 30_000),
    });
  } catch (error) {
    throw new HubError(
      `hub injoignable (${url}) : ${error?.message || error}`,
      { url },
    );
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202)
    throw new HubError(payload.error || `HTTP ${response.status}`, {
      status: response.status,
      url,
    });
  return { status: response.status, payload };
}

export const getDatasets = () => request('/api/v1/datasets');
export const getSources = () => request('/api/v1/sources');
export const getSource = (id) =>
  request(`/api/v1/sources/${encodeURIComponent(id)}`);
export const getConnections = () => request('/api/v1/connections');
export const getAggregates = () => request('/api/v1/aggregates');
export const getLayers = () => request('/api/v1/layers');
export const getLayer = (id) =>
  request(`/api/v1/layers/${encodeURIComponent(id)}`);
export const getHealth = () => request('/health');

export const queryHub = (connection, sql, params = []) =>
  request('/api/v1/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ connection, sql, params }),
  });

export const refreshHub = (connection) =>
  request('/api/v1/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(connection ? { connection } : {}),
  });

/** Attend un instantané prêt : 202 signifie « mesure en cours ». */
export async function waitForDatasets({
  intervalMs = 2500,
  timeoutMs = 180_000,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { status, payload } = await getDatasets();
    if (status === 200) return payload;
    if (Date.now() > deadline) return payload;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

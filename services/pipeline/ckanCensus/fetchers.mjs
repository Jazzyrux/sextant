/**
 * Les deux lectures HTTP du recensement.
 *
 * `fetchJson` relit une action CKAN en JSON, `fetchText` un fichier de donnees
 * en octets. Les deux portent le meme en-tete, les memes delais et le meme
 * plafond de taille.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import {
  CKAN_CENSUS_MAX_BYTES,
  FETCH_TIMEOUT_MS,
  USER_AGENT,
  packageSearchUrl,
  textOf,
} from './schema.mjs';
import { datagouvPage } from './datagouv.mjs';

export async function fetchJson(
  url,
  {
    fetchImpl = globalThis.fetch,
    signal = null,
    timeoutMs = FETCH_TIMEOUT_MS,
    attempts = 3,
  } = {},
) {
  let lastError = null;
  const tries = Math.max(1, Math.min(5, Number(attempts) || 3));
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1000, Number(timeoutMs) || FETCH_TIMEOUT_MS),
    );
    const abort = () => controller.abort();
    if (signal) signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (body?.success === false)
        throw new Error(textOf(body?.error?.message || 'action refusée', 200));
      return body;
    } catch (error) {
      lastError = error;
      if (attempt < tries - 1) await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }
  throw lastError || new Error('page CKAN illisible');
}

/**
 * Une page de portail, quel que soit son dialecte. Le balayage ne connaît que
 * cette fonction : CKAN rend sa réponse telle quelle, data.gouv.fr passe par
 * son adaptateur, qui la remet au même format.
 */
export async function fetchPortalPage(
  portal,
  start,
  rows,
  { fetchImpl = globalThis.fetch, signal = null, timeoutMs = FETCH_TIMEOUT_MS } = {},
) {
  const body = await fetchJson(packageSearchUrl(portal, start, rows), {
    fetchImpl,
    signal,
    timeoutMs,
  });
  if ((portal?.dialect || '') === 'datagouv') return datagouvPage(body);
  return body;
}

export async function fetchText(
  url,
  {
    fetchImpl = globalThis.fetch,
    maxBytes = CKAN_CENSUS_MAX_BYTES,
    timeoutMs = 45_000,
  } = {},
) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    throw new Error('URL de ressource illisible');
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('protocole non http');
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(1000, Number(timeoutMs) || 45_000),
  );
  try {
    const response = await fetchImpl(parsed.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'application/geo+json,application/json,text/csv,*/*', 'User-Agent': USER_AGENT },
    });
    if (!response.ok) {
      const final = response.url && response.url !== parsed.href ? ` après redirection vers ${response.url.slice(0, 160)}` : '';
      throw new Error(`HTTP ${response.status}${final}`);
    }
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes)
      throw new Error(`fichier de ${Math.round(declared / 1024 / 1024)} Mo`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error('fichier au-delà du plafond');
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

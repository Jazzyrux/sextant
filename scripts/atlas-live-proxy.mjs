/* Relais serveur allowlisté pour les sources live sans CORS.
 * Seule la route NHC CurrentStorms est relayée ; aucune URL arbitraire.
 */
const NHC_URL = 'https://www.nhc.noaa.gov/CurrentStorms.json';
const UA = 'SextantAtlas/1.0 (https://github.com/Jazzyrux/sextant)';

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function liveProxy(request, env, url) {
  if (url.pathname !== '/api/atlas/live/nhc') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'methode_refusee', reason: 'GET ou HEAD seulement' });
  }
  const readAt = new Date().toISOString();
  let upstream;
  try {
    upstream = await fetch(NHC_URL, {
      headers: { Accept: 'application/json', 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return json(timedOut ? 504 : 502, {
      ok: false,
      error: timedOut ? 'amont_delai' : 'amont_injoignable',
      reason: timedOut ? 'délai dépassé après 12 s — NHC sans réponse' : `NHC injoignable : ${String(error?.message || error).slice(0, 120)}`,
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  if (!upstream.ok) {
    await upstream.body?.cancel?.().catch?.(() => {});
    return json(502, {
      ok: false,
      error: 'amont_http',
      status: upstream.status,
      reason: `NHC HTTP ${upstream.status}`,
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  let data;
  try {
    data = await upstream.json();
  } catch {
    return json(502, {
      ok: false,
      error: 'reponse_non_json',
      reason: 'réponse NHC non JSON',
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.activeStorms)) {
    return json(502, {
      ok: false,
      error: 'reponse_invalide',
      reason: 'réponse NHC sans liste activeStorms',
      source: 'NOAA/NWS NHC — CurrentStorms.json',
      readAt,
    });
  }
  const body = {
    ok: true,
    fetchedAt: readAt,
    source: 'NOAA/NWS NHC & CPHC — CurrentStorms.json',
    activeStorms: data.activeStorms,
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

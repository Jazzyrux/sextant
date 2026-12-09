/**
 * Couche 1 — sonder un service interne. Ne lève jamais, plafonne le temps.
 */

/** Probe one internal service. Never throws, never takes longer than the timeout. */
export async function probe(name, baseUrl) {
  const url = String(baseUrl || '').trim();
  if (!url) return { name, status: 'not-configured' };
  const target = `${url.replace(/\/+$/, '')}/health`;
  try {
    const response = await fetch(target, {
      signal: AbortSignal.timeout(800),
      headers: { accept: 'application/json' },
    });
    if (!response.ok)
      return { name, status: 'down', url: target, http: response.status };
    const body = await response.json().catch(() => null);
    return {
      name,
      status: 'up',
      url: target,
      service: body?.service ?? null,
      version: body?.version ?? null,
    };
  } catch (error) {
    return { name, status: 'down', url: target, error: error?.name ?? 'error' };
  }
}

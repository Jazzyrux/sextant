/**
 * Couche 3 — composer la page d'état à partir des faits de /health.
 *
 * Quatre services sont listés : hub, starnet, pipeline, web. Chacun porte son
 * état réel (`up`, `down`, `not-configured`) et l'heure de son dernier contact
 * réussi. Rien n'est inventé : un service absent est écrit éteint.
 */

const ROWS = [
  { key: 'hub', label: 'Hub', sources: ['registers'], role: 'registres, données dans .gev/hub' },
  { key: 'starnet', label: 'StarNet', sources: ['starnet'], role: 'bureau, agents, intel' },
  { key: 'pipeline', label: 'Pipeline', sources: ['pipeline'], role: 'collecte et journal' },
  { key: 'web', label: 'Web', sources: ['web'], role: 'front, /api, /health' },
];

const ON = new Set(['up']);

/** Port lisible depuis l'URL sondée, ou null. */
function portOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  } catch {
    return null;
  }
}

export function statusView(health) {
  const services = health.services ?? {};
  return {
    ok: health.ok === true,
    commit: health.commit ?? 'unknown',
    startedAt: health.startedAt ?? null,
    uptimeSeconds: health.uptimeSeconds ?? null,
    checkedAt: new Date().toISOString(),
    rows: ROWS.map((row) => {
      const fact = row.sources.map((source) => services[source]).find(Boolean) ?? {
        status: 'down',
      };
      return {
        key: row.key,
        label: row.label,
        role: row.role,
        state: ON.has(fact.status) ? 'up' : 'down',
        raw: fact.status ?? 'down',
        port: portOf(fact.url),
        url: fact.url ?? null,
        lastContactAt: fact.lastContactAt ?? null,
        error: fact.error ?? null,
        http: fact.http ?? null,
      };
    }),
  };
}

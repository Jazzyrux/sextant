/**
 * One pipeline step, as a scheduler job.
 *
 * The legacy `services/pipeline/worker.mjs` owns its own sleep loop. This
 * adapter is the migration path: the same scan/read pair becomes a bounded job
 * on a team shift, so the pipeline and the agent harnesses share one queue,
 * one lease and one pause model instead of two clocks.
 *
 * It does not write a second cursor. The catalogue cursor stays in StarNet,
 * where the existing worker already keeps it.
 */

function timeout(ms) {
  return AbortSignal.timeout(Math.max(1000, Number(ms) || 180_000));
}

async function ask(base, pathname, { method = 'GET', body = null, timeoutMs } = {}) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      Origin: base,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: body === null ? undefined : JSON.stringify(body),
    signal: timeout(timeoutMs),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(
      `Pipeline ${pathname} HTTP ${response.status}: ${String(text).slice(-800)}`,
    );
  }
  return payload;
}

/**
 * @param {{payload?: object, root?: string}} context
 */
export async function run({ payload = {} } = {}) {
  const base = String(
    payload.starnetUrl || process.env.GEV_STARNET_URL || 'http://127.0.0.1:4180',
  ).replace(/\/+$/, '');
  const pages = Math.max(1, Math.min(Number(payload.pages) || 1, 20));
  const datasets = Math.max(1, Math.min(Number(payload.datasets) || 1, 20));

  const before = await ask(base, '/api/macro/datasets/status', { timeoutMs: 30_000 });
  let scanned = 0;
  if (!before?.complete) {
    const scan = await ask(base, `/api/macro/datasets/scan?pages=${pages}`, {
      method: 'POST',
      body: {},
    });
    scanned = Number(scan?.scanned) || 0;
  }
  const run = await ask(base, `/api/macro/datasets/run?limit=${datasets}`, {
    method: 'POST',
    body: {},
  });
  return {
    starnetUrl: base,
    scanned,
    read: Number(run?.run?.attempted) || 0,
    skipped: Number(run?.run?.skipped) || 0,
    staged: Number(run?.run?.staged) || 0,
    readiness: run?.catalog?.readiness || null,
    catalog: run?.catalog
      ? {
          scanned: run.catalog.scanned ?? null,
          total: run.catalog.total ?? null,
          pages: run.catalog.pages ?? null,
          nextPage: run.catalog.nextPage ?? null,
        }
      : null,
  };
}

/**
 * Probe every external documentation URL in the enterprise connector
 * catalogue. This is a network check, so it stays out of the unit-test suite
 * and runs through `npm run check:connector-docs`.
 *
 * A URL passes when its final response is 2xx or 3xx. Redirects are followed
 * to report the effective documentation page; HTTP errors, timeouts and
 * network failures fail the check.
 */
import { fileURLToPath } from 'node:url';
import { ENTERPRISE_CONNECTORS } from '../services/starnet/agents/enterpriseConnectors.js';

const DEFAULTS = Object.freeze({
  concurrency: 8,
  timeoutMs: 15_000,
  attempts: 2,
});

function isSuccess(status) {
  return status >= 200 && status < 400;
}

function shouldRetry(result, attempt, attempts) {
  if (attempt + 1 >= attempts) return false;
  return (
    result.status === 0 ||
    result.status === 408 ||
    result.status === 425 ||
    result.status === 429 ||
    result.status >= 500
  );
}

/**
 * Probe one documentation URL without exposing the response body.
 * @param {string} url
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.attempts]
 * @returns {Promise<{ok: boolean, url: string, status: number, ms: number, finalUrl: string, detail: string, attempts: number}>}
 */
export async function probeDocumentation(
  url,
  {
    fetchImpl = fetch,
    timeoutMs = DEFAULTS.timeoutMs,
    attempts = DEFAULTS.attempts,
  } = {},
) {
  const started = Date.now();
  let result = {
    ok: false,
    url,
    status: 0,
    ms: 0,
    finalUrl: url,
    detail: '',
    attempts: 0,
  };

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    result.attempts = attempt + 1;
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept:
            'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; SextantConnectorDocs/1.0)',
        },
      });
      await response.body?.cancel().catch(() => {});
      result = {
        ok: isSuccess(response.status),
        url,
        status: response.status,
        ms: Date.now() - started,
        finalUrl: response.url || url,
        detail: isSuccess(response.status)
          ? 'répond'
          : `HTTP ${response.status}`,
        attempts: attempt + 1,
      };
    } catch (error) {
      result = {
        ok: false,
        url,
        status: 0,
        ms: Date.now() - started,
        finalUrl: url,
        detail: String(error?.message || error).slice(0, 180),
        attempts: attempt + 1,
      };
    }
    if (!shouldRetry(result, attempt, attempts)) break;
  }

  return result;
}

async function mapWithConcurrency(items, concurrency, task) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), items.length) },
    async () => {
      while (true) {
        const index = next;
        next += 1;
        if (index >= items.length) return;
        results[index] = await task(items[index], index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/**
 * Check every connector's documentation URL once, even when two entries share
 * the same URL. Results retain the connector id for actionable output.
 * @param {object} [options]
 * @param {Array<object>} [options.connectors]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.concurrency]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.attempts]
 */
export async function checkConnectorDocumentation({
  connectors = ENTERPRISE_CONNECTORS,
  fetchImpl = fetch,
  concurrency = DEFAULTS.concurrency,
  timeoutMs = DEFAULTS.timeoutMs,
  attempts = DEFAULTS.attempts,
} = {}) {
  const byUrl = new Map();
  for (const connector of connectors) {
    if (!byUrl.has(connector.docs)) byUrl.set(connector.docs, []);
    byUrl.get(connector.docs).push(connector.id);
  }

  const targets = [...byUrl.entries()];
  const probes = await mapWithConcurrency(targets, concurrency, async ([url]) =>
    probeDocumentation(url, { fetchImpl, timeoutMs, attempts }),
  );
  const results = probes.map((probe, index) => ({
    ...probe,
    ids: byUrl.get(targets[index][0]),
  }));
  const uniqueUrls = results.length;

  return {
    connectors: connectors.length,
    uniqueUrls,
    results,
    failures: results.filter((result) => !result.ok),
  };
}

function formatLine(result) {
  const status = result.status ? String(result.status).padStart(3) : 'ERR';
  const redirect =
    result.finalUrl && result.finalUrl !== result.url
      ? ` -> ${result.finalUrl}`
      : '';
  return `${result.ok ? 'OK  ' : 'FAIL'} ${status}  ${result.ids.join(', ')}  ${result.url}${redirect} (${result.ms} ms, ${result.attempts} essai(s))`;
}

async function main() {
  const json = process.argv.includes('--json');
  const result = await checkConnectorDocumentation();
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    console.log(
      `Documentation externe : ${result.uniqueUrls} URL(s) unique(s) pour ${result.connectors} connecteur(s).`,
    );
    for (const probe of result.results) console.log(formatLine(probe));
    console.log(
      `\n${result.uniqueUrls - result.failures.length}/${result.uniqueUrls} URL(s) répondent.`,
    );
    if (result.failures.length > 0) {
      console.error(`\n${result.failures.length} URL(s) en échec :`);
      for (const failure of result.failures) {
        console.error(
          `- ${failure.ids.join(', ')} : ${failure.url} (${failure.detail})`,
        );
      }
    }
  }
  if (result.failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

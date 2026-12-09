/**
 * Layer 3 — the reachability watch.
 *
 * Probes every catalogue entry, writes the report file and hands the result to
 * layer 4. The network call is layer 1.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  BULK_DIRECTORIES,
  brazilLatest,
  companiesHouseLatest,
} from '../../services/starnet/agents/bulkDirectories.js';
import { USER_AGENT } from './settings.mjs';

export function createProbe({ values, report, root, watchPath, requestArchive }) {
  async function probe(entry) {
    const started = Date.now();
    const url = entry.download?.url || entry.url;
    try {
      const response = await requestArchive(url, {
        timeoutMs: Number(values.timeout) || 20_000,
        range: 'bytes=0-8191',
        headers: {
          Accept: 'application/xml, application/json, text/html, */*',
          'User-Agent': USER_AGENT,
          ...(entry.download?.headers || {}),
        },
      });
      let latest = null;
      if (entry.id === 'companieshouse' || entry.id === 'cnpj') {
        const body = await response.text();
        latest =
          entry.id === 'companieshouse'
            ? companiesHouseLatest(body)
            : brazilLatest(body);
      } else if (response.body) {
        await response.body.cancel().catch(() => {});
      }
      return {
        id: entry.id,
        url,
        ok: response.status >= 200 && response.status < 400,
        status: response.status,
        ms: Date.now() - started,
        latest: latest || null,
        error: null,
      };
    } catch (error) {
      return {
        id: entry.id,
        url,
        ok: false,
        status: null,
        ms: Date.now() - started,
        latest: null,
        error: String(error.message || error).slice(0, 200),
      };
    }
  }

  async function watch() {
    const results = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < BULK_DIRECTORIES.length) {
        const entry = BULK_DIRECTORIES[cursor];
        cursor += 1;
        results.push(await probe(entry));
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    results.sort(
      (a, b) =>
        BULK_DIRECTORIES.findIndex((entry) => entry.id === a.id) -
        BULK_DIRECTORIES.findIndex((entry) => entry.id === b.id),
    );
    const reachable = results.filter((result) => result.ok).length;
    const payload = {
      checkedAt: new Date().toISOString(),
      reachable,
      total: results.length,
      failures: results.filter((result) => !result.ok).length,
      results,
    };
    mkdirSync(root, { recursive: true });
    writeFileSync(watchPath, `${JSON.stringify(payload, null, 2)}\n`);
    report.watchReport({ report: payload, reportPath: watchPath });
    if (values['fail-on-error'] && reachable !== results.length) return false;
    return true;
  }

  return { probe, watch };
}

#!/usr/bin/env node
/**
 * Audit the live source registry the same way `source-scout` audits candidates:
 * one observed answer per source, reported, never trusted from a blog.
 *
 *   node scripts/live-sources-audit.mjs
 *   node scripts/live-sources-audit.mjs --only pegelonline,sncf-gtfsrt
 *   node scripts/live-sources-audit.mjs --write
 *
 * The report is written to `.gev/live-sources/audit.json`. `--write` also
 * updates `src/live/sources.json`, which is what promotes a row into a layer;
 * without it the audit is read-only, like the scout's candidate queue.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { LIVE_SOURCES } from '../src/live/registry.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const registryPath = resolve(root, 'src/live/sources.json');
const outDir = resolve(root, '.gev/live-sources');
const UA = 'Sextant-live-audit/1.0 (+https://sextant.local)';

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    timeout: { type: 'string', default: '15000' },
    concurrency: { type: 'string', default: '6' },
    write: { type: 'boolean', default: false },
  },
});
const timeoutMs = Number(values.timeout) || 15_000;
const concurrency = Math.max(1, Number(values.concurrency) || 6);
const only = values.only
  ? new Set(values.only.split(',').map((id) => id.trim()))
  : null;
const targets = LIVE_SOURCES.filter((entry) => !only || only.has(entry.id));

function deadline(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('deadline')), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function probeHttp(entry) {
  const target = entry.probe_url || entry.url;
  const started = Date.now();
  const guard = deadline(timeoutMs);
  try {
    const response = await fetch(target, {
      signal: guard.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: '*/*' },
    });
    const buffer = await response.arrayBuffer();
    return {
      ok: response.ok,
      status: response.status,
      ms: Date.now() - started,
      ctype: response.headers.get('content-type') || '',
      sample: Buffer.from(buffer.slice(0, 200))
        .toString('utf8')
        .replace(/\s+/g, ' ')
        .trim(),
      checked_at: new Date().toISOString(),
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      ms: Date.now() - started,
      error: String(error?.message || error).slice(0, 200),
      checked_at: new Date().toISOString(),
    };
  } finally {
    guard.done();
  }
}

/** A pushed feed is checked by its real handshake, not by an HTTP status. */
function probeWebSocket(entry) {
  return new Promise((done) => {
    const started = Date.now();
    const url = new URL(
      String(entry.probe_url || entry.url).replace(/^mqtts?:/, 'wss:'),
    );
    const socket = tlsConnect(
      {
        host: url.hostname,
        port: Number(url.port) || 443,
        servername: url.hostname,
      },
      () => {
        const subprotocol =
          entry.protocol === 'mqtt' ? 'Sec-WebSocket-Protocol: mqtt\r\n' : '';
        socket.write(
          `GET ${url.pathname || '/'} HTTP/1.1\r\nHost: ${url.hostname}\r\n` +
            `Upgrade: websocket\r\nConnection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${Buffer.from(String(Date.now())).toString('base64')}\r\n` +
            `Sec-WebSocket-Version: 13\r\n${subprotocol}\r\n`,
        );
        socket.once('data', (chunk) => {
          const head = chunk.toString('latin1').split('\r\n')[0] || '';
          const status = Number(head.split(' ')[1]) || null;
          done({
            ok: status === 101,
            status: status || 101,
            note: status === 101 ? 'handshake 101' : head.slice(0, 120),
            ms: Date.now() - started,
            checked_at: new Date().toISOString(),
          });
          socket.destroy();
        });
      },
    );
    socket.setTimeout(timeoutMs, () => {
      done({
        ok: false,
        status: null,
        error: 'timeout',
        ms: Date.now() - started,
      });
      socket.destroy();
    });
    socket.on('error', (error) =>
      done({
        ok: false,
        status: null,
        error: String(error?.message || error).slice(0, 200),
        ms: Date.now() - started,
      }),
    );
  });
}

function probeBroker(entry) {
  return new Promise((done) => {
    const started = Date.now();
    const url = new URL(entry.probe_url || entry.url);
    const port = Number(url.port) || 8883;
    const socket =
      port === 8883
        ? tlsConnect({ host: url.hostname, port })
        : netConnect({ host: url.hostname, port });
    socket.setTimeout(timeoutMs, () => {
      done({
        ok: false,
        status: null,
        error: 'timeout',
        ms: Date.now() - started,
      });
      socket.destroy();
    });
    socket.on('error', (error) =>
      done({
        ok: false,
        status: null,
        error: String(error?.message || error).slice(0, 200),
        ms: Date.now() - started,
      }),
    );
    socket.on('connect', () => {
      done({
        ok: true,
        status: 101,
        note: `broker ${url.hostname}:${port}`,
        ms: Date.now() - started,
      });
      socket.destroy();
    });
  });
}

async function probe(entry) {
  const mode = entry.probe_with || entry.protocol;
  const target = entry.probe_url || entry.url;
  if (mode === 'ws') return probeWebSocket(entry);
  if (mode === 'mqtt')
    return String(target).startsWith('wss://')
      ? probeWebSocket(entry)
      : probeBroker(entry);
  return probeHttp(entry);
}

let cursor = 0;
const results = new Map();
async function worker() {
  while (cursor < targets.length) {
    const entry = targets[cursor];
    cursor += 1;
    const result = await probe(entry);
    results.set(entry.id, result);
    console.log(
      `${result.ok ? 'ok' : 'ko'} ${entry.id.padEnd(24)} ${result.status ?? '-'} ${result.ms ?? '-'}ms ${
        result.error || result.note || result.ctype || ''
      }`.trim(),
    );
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

const auditedAt = new Date().toISOString().slice(0, 10);
mkdirSync(outDir, { recursive: true });
const report = {
  auditedAt,
  total: targets.length,
  ok: [...results.values()].filter((result) => result.ok).length,
  results: Object.fromEntries(results),
};
writeFileSync(
  resolve(outDir, 'audit.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);

if (values.write) {
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  registry.generated = auditedAt;
  registry.sources = registry.sources.map((entry) => ({
    ...entry,
    probe: results.get(entry.id) || entry.probe || null,
  }));
  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
}

console.log(
  `\n${report.total} audited · ${report.ok} ok · ${report.total - report.ok} not confirmed`,
);
console.log(
  `report: ${resolve(outDir, 'audit.json')}${values.write ? ' · registry updated' : ''}`,
);

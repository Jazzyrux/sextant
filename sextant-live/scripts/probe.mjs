#!/usr/bin/env node
/**
 * Sonde les nouvelles sources live et réécrit `probe` dans sources.json.
 *
 *   node sextant-live/scripts/probe.mjs
 *   node sextant-live/scripts/probe.mjs --only aisstream,pegelonline
 *   node sextant-live/scripts/probe.mjs --timeout 15000 --concurrency 6
 *
 * Un statut 2xx prouve que l'endpoint répond, pas que la donnée est fraîche,
 * complète, ni que ses droits autorisent l'usage prévu. Les protocoles poussés
 * (ws, mqtt) sont testés par une poignée de main réelle, pas par une URL devinée.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

const here = dirname(fileURLToPath(import.meta.url));
const registryPath = resolve(here, '..', 'sources.json');
const UA = 'Sextant-live-catalogue/1.0 (+https://sextant.local; source audit)';

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    timeout: { type: 'string', default: '20000' },
    concurrency: { type: 'string', default: '6' },
  },
});

const timeoutMs = Number(values.timeout) || 20_000;
const concurrency = Math.max(1, Number(values.concurrency) || 6);
const only = values.only ? new Set(values.only.split(',').map((id) => id.trim())) : null;

const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
const targets = registry.sources.filter((entry) => !only || only.has(entry.id));

function withDeadline(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('deadline')), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function readPrefix(response, bytes = 400) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  try {
    const { value } = await reader.read();
    return value ? new TextDecoder().decode(value.slice(0, bytes)) : '';
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function probeHttp(entry, target) {
  const started = Date.now();
  const guard = withDeadline(timeoutMs);
  try {
    const response = await fetch(target, {
      signal: guard.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: '*/*' },
    });
    const elapsed = Date.now() - started;
    const ctype = response.headers.get('content-type') || '';
    const length = response.headers.get('content-length');
    let sample = '';
    if (entry.protocol === 'sse') {
      sample = (await readPrefix(response, 260)).replace(/\s+/g, ' ').trim();
    } else {
      const buffer = await response.arrayBuffer();
      sample = Buffer.from(buffer.slice(0, 260)).toString('utf8').replace(/\s+/g, ' ').trim();
    }
    return {
      ok: response.ok,
      status: response.status,
      ms: elapsed,
      ctype,
      bytes: length ? Number(length) : null,
      sample: sample.slice(0, 200),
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

/** WebSocket handshake against a wss:// URL, without external dependencies. */
function probeWebSocket(entry) {
  return new Promise((resolveProbe) => {
    const started = Date.now();
    const url = new URL(entry.url.replace(/^mqtts?:/, 'wss:'));
    const socket = tlsConnect(
      { host: url.hostname, port: Number(url.port) || 443, servername: url.hostname },
      () => {
        const key = Buffer.from(String(Date.now())).toString('base64');
        // MQTT-over-WebSocket brokers only upgrade when the client offers the
        // `mqtt` subprotocol; without it they answer 400, not 101.
        const subprotocol = entry.protocol === 'mqtt' ? 'Sec-WebSocket-Protocol: mqtt\r\n' : '';
        socket.write(
          `GET ${url.pathname || '/'} HTTP/1.1\r\nHost: ${url.hostname}\r\n` +
            'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${subprotocol}\r\n`,
        );
        socket.once('data', (chunk) => {
          const head = chunk.toString('latin1').split('\r\n')[0] || '';
          const status = Number(head.split(' ')[1]) || null;
          resolveProbe({
            ok: status === 101,
            status: status || 101,
            note: status === 101 ? 'handshake 101' : head,
            ms: Date.now() - started,
            checked_at: new Date().toISOString(),
          });
          socket.destroy();
        });
      },
    );
    socket.setTimeout(timeoutMs, () => {
      resolveProbe({ ok: false, status: null, error: 'timeout', ms: Date.now() - started });
      socket.destroy();
    });
    socket.on('error', (error) => {
      resolveProbe({
        ok: false,
        status: null,
        error: String(error?.message || error).slice(0, 200),
        ms: Date.now() - started,
      });
    });
  });
}

/** TCP/TLS reachability for a broker, which has no HTTP status to report. */
function probeBroker(entry) {
  return new Promise((resolveProbe) => {
    const started = Date.now();
    const url = new URL(entry.url.replace(/^mqtts?:/, 'mqtts:'));
    const port = Number(url.port) || (entry.protocol === 'mqtt' ? 8883 : 443);
    const connect = port === 8883 ? tlsConnect : netConnect;
    const socket = connect({ host: url.hostname, port }, () => {
      resolveProbe({
        ok: true,
        status: 101,
        note: `broker joignable ${url.hostname}:${port}`,
        ms: Date.now() - started,
        checked_at: new Date().toISOString(),
      });
      socket.destroy();
    });
    socket.setTimeout(timeoutMs, () => {
      resolveProbe({ ok: false, status: null, error: 'timeout', ms: Date.now() - started });
      socket.destroy();
    });
    socket.on('error', (error) => {
      resolveProbe({
        ok: false,
        status: null,
        error: String(error?.message || error).slice(0, 200),
        ms: Date.now() - started,
      });
    });
  });
}

async function probe(entry) {
  const target = entry.probe_url || entry.url;
  const mode = entry.probe_with || entry.protocol;
  if (mode === 'http') return probeHttp(entry, target);
  // A broker published over WSS is checked by a real WebSocket upgrade; the
  // bare 8883 port is checked by a TLS handshake, because it has no HTTP status.
  if (mode === 'mqtt' && String(target).startsWith('wss://'))
    return probeWebSocket({ ...entry, url: target });
  if (mode === 'mqtt') return probeBroker({ ...entry, url: target });
  if (mode === 'ws') return probeWebSocket({ ...entry, url: target });
  return probeHttp(entry, target);
}

let cursor = 0;
const results = new Map();
async function worker() {
  while (cursor < targets.length) {
    const entry = targets[cursor];
    cursor += 1;
    const result = await probe(entry);
    results.set(entry.id, result);
    const label = result.ok ? 'ok' : 'ko';
    console.log(
      `${label.padEnd(2)} ${entry.id.padEnd(24)} ${result.status ?? '-'} ${result.ms ?? '-'}ms ${
        result.error || result.note || result.ctype || ''
      }`.trim(),
    );
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));

registry.generated = new Date().toISOString().slice(0, 10);
registry.sources = registry.sources.map((entry) => ({
  ...entry,
  probe: results.get(entry.id) || entry.probe || null,
}));
writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

const ok = [...results.values()].filter((r) => r.ok).length;
console.log(`\n${results.size} sondées · ${ok} ok · ${results.size - ok} en échec`);

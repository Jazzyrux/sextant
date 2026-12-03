#!/usr/bin/env node
/**
 * Keep the three services up, separately.
 *
 *   socle      port 4173  God’s Eye View (Vite, map providers, no agent module)
 *   starnet    port 4180  offices, armies, intel, platform, agent routes
 *   source     port 4190  crawl orchestration and the data journal
 *
 * Each service has its own child, its own health probe and its own backoff, so
 * a stuck agent cycle restarts the mine without taking the globe down. The
 * pipeline worker is a child of the pipeline server; stopping the server stops
 * the worker.
 *
 * The health probe never uses an agent route for the socle: that route is now
 * a proxy to the mine, and a busy mine would look like a dead globe.
 */

import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { get } from 'node:http';
import { resolve } from 'node:path';

const ROOT = resolve('.');
const LOG = resolve(ROOT, '.gev', 'watchdog.log');
const SERVE_MODE = process.env.GEV_SERVE === 'preview' ? 'preview' : 'dev';
const HEARTBEAT_MS = 60_000;
const WARMUP_MS = Number(process.env.GEV_HEALTH_WARMUP_MS) || 120_000;
const FAILURES_BEFORE_RESTART = Number(process.env.GEV_HEALTH_FAILURES) || 3;

const SERVICES = [
  {
    name: 'starnet',
    port: Number(process.env.GEV_STARNET_PORT) || 4180,
    health: '/health',
    command: [process.execPath, resolve(ROOT, 'services', 'starnet', 'server.mjs')],
    env: {
      GEV_STARNET_HOST: process.env.GEV_STARNET_HOST || '127.0.0.1',
      GEV_STARNET_PORT: String(Number(process.env.GEV_STARNET_PORT) || 4180),
    },
  },
  {
    name: 'source',
    port: Number(process.env.GEV_PIPELINE_PORT) || 4190,
    health: '/health',
    command: [process.execPath, resolve(ROOT, 'services', 'pipeline', 'server.mjs')],
    env: {
      GEV_PIPELINE_HOST: process.env.GEV_PIPELINE_HOST || '127.0.0.1',
      GEV_PIPELINE_PORT: String(Number(process.env.GEV_PIPELINE_PORT) || 4190),
    },
  },
  {
    name: 'socle',
    port: Number(process.env.GEV_PORT) || 4173,
    health: '/',
    command: [
      process.execPath,
      resolve(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
      ...(SERVE_MODE === 'preview' ? ['preview'] : []),
      '--host',
      process.env.GEV_HOST || '127.0.0.1',
      '--port',
      String(Number(process.env.GEV_PORT) || 4173),
      '--strictPort',
    ],
    env: {
      GEV_STARNET_URL: `http://127.0.0.1:${Number(process.env.GEV_STARNET_PORT) || 4180}`,
      GEV_PIPELINE_URL: `http://127.0.0.1:${Number(process.env.GEV_PIPELINE_PORT) || 4190}`,
      GEV_OWNER_ACCESS: process.env.GEV_OWNER_ACCESS || '1',
    },
  },
];

let stopping = false;

function log(line) {
  const stamp = new Date().toISOString();
  try {
    mkdirSync(resolve(ROOT, '.gev'), { recursive: true });
    appendFileSync(LOG, `${stamp} ${line}\n`);
  } catch {
    // A log that cannot be written must not stop the supervisor.
  }
  console.log(`[watchdog ${stamp}] ${line}`);
}

function probe(service) {
  return new Promise((done) => {
    const request = get(
      {
        host: '127.0.0.1',
        port: service.port,
        path: service.health,
        timeout: 15_000,
      },
      (response) => {
        response.resume();
        done(response.statusCode < 500);
      },
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', () => done(false));
  });
}

function createService(definition) {
  return {
    ...definition,
    child: null,
    restarts: 0,
    failures: 0,
    startedAt: 0,
    timer: null,
    restarting: false,
  };
}

function schedule(service, wait, reason) {
  if (stopping || service.timer) return;
  if (service.child && service.child.exitCode === null) return;
  log(`${service.name}: restart in ${wait}ms (${reason})`);
  service.timer = setTimeout(() => {
    service.timer = null;
    start(service);
  }, wait);
}

function start(service) {
  if (stopping) return;
  if (service.child && service.child.exitCode === null) return;
  if (service.timer) {
    clearTimeout(service.timer);
    service.timer = null;
  }
  service.startedAt = Date.now();
  service.failures = 0;
  service.restarting = false;
  service.child = spawn(service.command[0], service.command.slice(1), {
    cwd: ROOT,
    env: { ...process.env, ...service.env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const spawned = service.child;
  log(
    `${service.name}: start pid=${spawned.pid} port=${service.port} restarts=${service.restarts}`,
  );
  spawned.on('exit', (code, signal) => {
    const uptime = Math.round((Date.now() - service.startedAt) / 1000);
    log(
      `${service.name}: exit pid=${spawned.pid} code=${code} signal=${signal || '-'} uptime=${uptime}s`,
    );
    if (stopping) return;
    if (service.child === spawned) service.child = null;
    service.restarts += 1;
    const wait = code === 1 ? 3000 : Math.min(30_000, 2000 * service.restarts);
    schedule(service, wait, `attempt ${service.restarts}`);
  });
}

function killService(service, reason) {
  if (!service.child || service.child.exitCode !== null || service.restarting) return;
  service.restarting = true;
  log(`${service.name}: health restart (${reason}) pid=${service.child.pid}`);
  const doomed = service.child;
  try {
    doomed.kill();
  } catch {
    // The exit handler schedules the restart.
  }
  setTimeout(() => {
    if (doomed.exitCode !== null) return;
    log(`${service.name}: force killing pid=${doomed.pid}`);
    spawn(
      process.platform === 'win32' ? 'taskkill' : 'kill',
      process.platform === 'win32'
        ? ['/PID', String(doomed.pid), '/T', '/F']
        : ['-9', String(doomed.pid)],
      { stdio: 'ignore' },
    );
  }, 10_000).unref();
}

const supervised = SERVICES.map(createService);

const heartbeat = setInterval(async () => {
  for (const service of supervised) {
    if (!service.child || service.child.exitCode !== null) continue;
    const uptime = Math.round((Date.now() - service.startedAt) / 1000);
    if (Date.now() - service.startedAt < WARMUP_MS) {
      log(`${service.name}: alive pid=${service.child.pid} uptime=${uptime}s (warm-up)`);
      continue;
    }
    const healthy = await probe(service);
    if (healthy) {
      service.failures = 0;
      log(`${service.name}: alive pid=${service.child.pid} uptime=${uptime}s health=ok`);
      continue;
    }
    service.failures += 1;
    log(
      `${service.name}: alive pid=${service.child.pid} uptime=${uptime}s health=fail (${service.failures}/${FAILURES_BEFORE_RESTART})`,
    );
    if (service.failures >= FAILURES_BEFORE_RESTART)
      killService(service, `${service.failures} health checks failed`);
  }
}, HEARTBEAT_MS);
heartbeat.unref?.();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    log(`received ${signal}`);
    for (const service of supervised) {
      service.child?.kill(signal);
      if (service.timer) clearTimeout(service.timer);
    }
    setTimeout(() => process.exit(0), 8000).unref();
  });
}

// The mine first: the socle's proxy and the pipeline's worker both expect it.
for (const service of supervised) start(service);
log(`supervising ${supervised.map((service) => `${service.name}:${service.port}`).join(' ')}`);

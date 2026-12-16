#!/usr/bin/env node
/**
 * Capture les réponses réelles des lectures StarNet publiées par le Worker.
 *
 * Le service StarNet tourne sur Node (fichiers du dépôt, SQLite, agents) et ne
 * peut pas être exécuté dans un Worker Cloudflare. Ce script démarre le vrai
 * serveur StarNet sur un port local, lit ses quatre routes publiques et écrit
 * les réponses dans `public/data/starnet/` pour que le binding `ATLAS_SERVICE`
 * du Worker les serve sans données de démonstration ni valeurs inventées.
 */

import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.STARNET_SNAPSHOT_PORT || 4391);
const output = resolve(root, 'public', 'data', 'starnet');
const routes = [
  ['map', '/api/starnet/map'],
  ['offices', '/api/starnet/offices'],
  ['intel-summary', '/api/intel/summary'],
  ['platform-summary', '/api/platform/summary'],
];

const child = spawn(process.execPath, ['services/starnet/server.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    GEV_STARNET_HOST: '127.0.0.1',
    GEV_STARNET_PORT: String(port),
    STARNET_BOOT_PROVIDERS: '0',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let log = '';
child.stdout.on('data', (chunk) => { log += chunk; });
child.stderr.on('data', (chunk) => { log += chunk; });

async function waitHealth() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      throw new Error(`StarNet s’est arrêté avant d’être prêt : ${log.trim()}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      // Le port n’écoute pas encore.
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error(`StarNet ne répond pas sur le port ${port} : ${log.trim()}`);
}

try {
  await waitHealth();
  await mkdir(output, { recursive: true });
  for (const [name, path] of routes) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      headers: { Accept: 'application/json' },
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${path} a répondu HTTP ${response.status} : ${text.slice(0, 200)}`);
    JSON.parse(text);
    await writeFile(resolve(output, `${name}.json`), text.endsWith('\n') ? text : `${text}\n`);
    console.log(`${path} → public/data/starnet/${name}.json (${text.length} octets)`);
  }
} finally {
  child.kill('SIGTERM');
  await new Promise((done) => {
    if (child.exitCode !== null) return done();
    child.once('exit', done);
    setTimeout(() => {
      child.kill('SIGKILL');
      done();
    }, 3_000).unref();
  });
}

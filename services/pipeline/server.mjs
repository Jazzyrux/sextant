#!/usr/bin/env node
/**
 * LE PIPELINE DE DONNÉES — façade du service.
 *
 * Ce fichier n'assemble que trois choses : un serveur HTTP, un worker
 * facultatif et l'arrêt propre. Les routes vivent dans `router.mjs`, les
 * contrôleurs dans `controllers/`, les cas d'usage dans `services/`, les
 * accès aux données dans `repositories/` et les calculs purs dans `domain/`.
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';

import { HOST, PORT, ROOT, STARNET_URL, WORKER } from './config.mjs';
import { sendJson } from './http/json.mjs';
import { route } from './router.mjs';

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    if (res.headersSent) return res.destroy();
    console.error('[pipeline] route failed:', error?.stack || error);
    sendJson(res, 500, {
      error: 'Le pipeline a échoué sur cette route.',
      detail: String(error?.message || error).slice(0, 300),
    });
  });
});

let worker = null;
function startWorker() {
  if (!WORKER) return;
  worker = spawn(
    process.execPath,
    [path.join(ROOT, 'services', 'pipeline', 'worker.mjs')],
    {
      cwd: ROOT,
      env: { ...process.env, GEV_STARNET_URL: STARNET_URL },
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );
  worker.on('exit', (code, signal) => {
    console.warn(`[pipeline] worker exit code=${code} signal=${signal || '-'}`);
    worker = null;
  });
}

server.listen(PORT, HOST, () => {
  console.log(
    `[pipeline] écoute sur http://${HOST}:${PORT} — starnet: ${STARNET_URL}`,
  );
  startWorker();
});

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    worker?.kill(signal);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

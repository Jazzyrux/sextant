#!/usr/bin/env node
/**
 * STARNET — the office service.
 *
 * Everything that thinks, collects, enriches, names or repairs lives here:
 * the agent modules, the intel store, the platform registry and the routes
 * that drive them. The globe no longer imports any of it; it forwards the
 * `/api/macro`, `/api/businesses`, `/api/intel`, `/api/platform` and
 * `/api/admin/connections` prefixes to this process (or to its container).
 *
 * This file is the façade only: it loads the environment, builds the router,
 * listens, starts the lazy provider pass and closes on a signal. The layers
 * live under `api/` — config, http, repositories, services, controllers.
 */

import './env.mjs';

import http from 'node:http';

import { HOST, PORT, ROOT } from './api/config.mjs';
import { createRouter } from './api/router.mjs';

// Un carnet vide reste vide : StarNet ne seede aucune ligne DÉMO par défaut.
// Le seed explicite reste possible avec GEV_BUSINESS_DEMO=1 ou l'action `seed`.
if (process.env.GEV_BUSINESS_DEMO === undefined) process.env.GEV_BUSINESS_DEMO = '0';

const { stack, ensureProviders } = createRouter({ root: ROOT });

const server = http.createServer((req, res) => stack.handle(req, res));
server.listen(PORT, HOST, () => {
  console.log(
    `[starnet] StarNet API écoute sur http://${HOST}:${PORT} — interface unique : http://127.0.0.1:8787/`,
  );
  // La station lit le niveau dans le save ; le registre de production est la
  // source mesurée. Cette passe comble l'écart sans créditer autre chose.
  // It reads the production ledger and rewrites the save synchronously; on a
  // 59 M-row book that must not run inside the `listen` callback, or `/health`
  // accepts a socket and never answers. It is therefore opt-in; the API must
  // stay answerable even when the save is large.
  // The health socket is open before the agent graph is imported. The graph
  // is still started without waiting for a first request, so the station keeps
  // working; `STARNET_BOOT_PROVIDERS=0` makes the process API-only.
  if (process.env.STARNET_BOOT_PROVIDERS !== '0')
    setTimeout(() => {
      ensureProviders().catch((error) =>
        console.error(`[starnet] providers indisponibles: ${error?.message || error}`),
      );
    }, 100).unref();
  if (process.env.STARNET_XP_SYNC === '1')
    setTimeout(() => {
      import('./agents/xpSync.js')
        .then(({ startProductionXpSync }) => startProductionXpSync({ root: ROOT }))
        .catch((error) =>
          console.error(`[starnet] xp sync indisponible: ${error?.message || error}`),
        );
    }, 5_000).unref();
});

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    console.log(`[starnet] ${signal} reçu, arrêt`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

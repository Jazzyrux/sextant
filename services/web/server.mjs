#!/usr/bin/env node
/**
 * The published application: one process, one port.
 *
 * `vite preview` serves the built client from `dist/` and calls every API
 * plugin's `configurePreviewServer` hook, so the same routes that answer
 * `/api/...` under `npm run dev` answer here too. This file adds the routes
 * preview does not have: `GET /health`, which names the deployed commit, the
 * start time and the real state of each internal service, and `GET /etat`,
 * which renders that state as one page.
 *
 * Nothing here is a second implementation of the API. The provider modules in
 * `server/providers/` stay the only source of routes.
 *
 * Façade (couche 5) : assembler preview, /health, /etat et l'arrêt propre.
 */
import path from 'node:path';
import { preview } from 'vite';

import { ROOT, trustPlatformHostname } from './config.mjs';
import { healthPlugin, statusPlugin } from './http.mjs';
import { deployedCommit } from './repositories/commit.mjs';
import { healthBody } from './services/health.mjs';
import { statusView } from './services/status.mjs';

const COMMIT = deployedCommit();
const facts = () => healthBody({ root: ROOT, commit: COMMIT });

async function start() {
  trustPlatformHostname();
  const port = Number.parseInt(process.env.PORT, 10) || 4173;
  const host = process.env.HOST || '0.0.0.0';
  const server = await preview({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    mode: 'production',
    plugins: [
      healthPlugin(facts),
      statusPlugin(async () => statusView(await facts())),
    ],
    // No `allowedHosts` here: the config's own GEV_ALLOWED_HOSTS list stays
    // authoritative, so this server never answers an unknown Host header.
    preview: { host, port, strictPort: true },
  });
  server.printUrls();
  console.log(`[web] commit ${COMMIT} — ready at http://${host}:${port}/`);

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      await server.close();
      process.exit(0);
    });
  }
}

start().catch((error) => {
  console.error(`[web] start refused: ${error?.stack || error}`);
  process.exitCode = 1;
});

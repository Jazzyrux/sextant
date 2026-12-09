#!/usr/bin/env node
/**
 * The published application: one process, one port.
 *
 * `vite preview` serves the built client from `dist/` and calls every API
 * plugin's `configurePreviewServer` hook, so the same routes that answer
 * `/api/...` under `npm run dev` answer here too. This file adds the one route
 * preview does not have: `GET /health`, which names the deployed commit, the
 * start time and the real state of each internal service.
 *
 * Nothing here is a second implementation of the API. The provider modules in
 * `server/providers/` stay the only source of routes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STARTED_AT = new Date();

/**
 * 7-character commit id of the running image, or `unknown`.
 *
 * The Dockerfile defaults `GIT_SHA` to the literal `unknown`, so that value
 * must not shadow the platform's own commit (Render sets RENDER_GIT_COMMIT).
 */
function deployedCommit() {
  const explicit = [
    process.env.GIT_SHA,
    process.env.SOURCE_COMMIT,
    process.env.RENDER_GIT_COMMIT,
    process.env.FLY_MACHINE_VERSION,
  ]
    .map((value) => String(value || '').trim())
    .find((value) => value && value !== 'unknown');
  if (explicit) return explicit.slice(0, 7);
  // A plain checkout run outside Docker: read the ref the branch points at.
  // `.git` is a directory in a clone and a `gitdir:` pointer in a worktree.
  try {
    let gitDir = path.join(ROOT, '.git');
    try {
      const dotGit = readFileSync(gitDir, 'utf8');
      if (dotGit.startsWith('gitdir: ')) {
        gitDir = path.resolve(ROOT, dotGit.slice(8).trim());
      }
    } catch {
      // `.git` is a directory: gitDir already points at it.
    }
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (head.startsWith('ref: ')) {
      const ref = readFileSync(path.join(gitDir, head.slice(5)), 'utf8').trim();
      return ref.slice(0, 7);
    }
    return head.slice(0, 7);
  } catch {
    return 'unknown';
  }
}

const COMMIT = deployedCommit();

/**
 * Trust this host's own public name, and nothing else. Host headers outside
 * this list still get 403 (a DNS-rebinding name must not reach the key
 * proxies). Render publishes the assigned name as RENDER_EXTERNAL_HOSTNAME, so
 * a blueprint deploy needs no host setting by hand.
 */
function trustPlatformHostname() {
  const names = [process.env.RENDER_EXTERNAL_HOSTNAME, process.env.PUBLIC_HOSTNAME]
    .map((name) => String(name || '').trim())
    .filter(Boolean);
  if (!names.length) return;
  const configured = String(process.env.GEV_ALLOWED_HOSTS || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  process.env.GEV_ALLOWED_HOSTS = [...new Set([...configured, ...names])].join(',');
}

/** Probe one internal service. Never throws, never takes longer than the timeout. */
async function probe(name, baseUrl) {
  const url = String(baseUrl || '').trim();
  if (!url) return { name, status: 'not-configured' };
  const target = `${url.replace(/\/+$/, '')}/health`;
  try {
    const response = await fetch(target, {
      signal: AbortSignal.timeout(800),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return { name, status: 'down', url: target, http: response.status };
    const body = await response.json().catch(() => null);
    return {
      name,
      status: 'up',
      url: target,
      service: body?.service ?? null,
      version: body?.version ?? null,
    };
  } catch (error) {
    return { name, status: 'down', url: target, error: error?.name ?? 'error' };
  }
}

function voiceState() {
  const providers = [];
  if (String(process.env.OPENAI_API_KEY || '').trim()) providers.push('openai');
  if (String(process.env.GEMINI_API_KEY || '').trim()) providers.push('gemini');
  return {
    status: providers.length ? 'ready' : 'no-key',
    providers,
    // Speech is browser WebRTC; the server only mints short-lived secrets.
    mode: 'browser-webrtc',
  };
}

/**
 * `/health` middleware. Installed on the preview server before its static
 * handler, so it answers before the SPA fallback.
 */
function healthPlugin() {
  const handler = async (_req, res) => {
    const [registers, starnet, pipeline] = await Promise.all([
      probe('registers', process.env.HUB_URL || process.env.GEV_HUB_URL),
      probe('starnet', process.env.GEV_STARNET_URL),
      probe('pipeline', process.env.GEV_PIPELINE_URL),
    ]);
    const body = {
      ok: true,
      service: 'sextant-app',
      version: process.env.APP_VERSION || COMMIT,
      commit: COMMIT,
      startedAt: STARTED_AT.toISOString(),
      uptimeSeconds: Math.round((Date.now() - STARTED_AT.getTime()) / 1000),
      node: process.version,
      services: {
        web: { status: 'up', source: 'vite-preview', root: ROOT },
        api: { status: 'up', source: 'vite-middleware', prefix: '/api' },
        registers,
        voice: voiceState(),
        realtime: voiceState(),
        starnet,
        pipeline,
      },
    };
    const payload = JSON.stringify(body);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  };
  return {
    name: 'sextant-health',
    configurePreviewServer(server) {
      server.middlewares.use('/health', handler);
    },
  };
}

async function start() {
  trustPlatformHostname();
  const port = Number.parseInt(process.env.PORT, 10) || 4173;
  const host = process.env.HOST || '0.0.0.0';
  const server = await preview({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    mode: 'production',
    plugins: [healthPlugin()],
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

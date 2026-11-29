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
 * This is a plain Node HTTP server with a minimal Connect-style middleware
 * stack: the agent routes were written as Vite plugins, and mounting them here
 * keeps them unchanged while removing Vite and the client app from the agent
 * process entirely. This process serves no page at all: the only StarNet
 * interface is the harness on http://127.0.0.1:8787/.
 */

import './env.mjs';

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';


// Stripe is an external billable call; the screen polls every 25 s. A short
// cache keeps one page load from becoming four Stripe requests, while still
// refreshing the read model often enough for the offices.
let starNetCache = null;
let starNetCacheAt = 0;
async function cachedStarNetStatus() {
  if (starNetCache && Date.now() - starNetCacheAt < 30_000) return starNetCache;
  const { starNetStatus } = await import('./core/index.js');
  starNetCache = await starNetStatus();
  starNetCacheAt = Date.now();
  return starNetCache;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOST = process.env.GEV_STARNET_HOST || process.env.GEV_MINE_HOST || '127.0.0.1';
const PORT =
  Number(process.env.GEV_STARNET_PORT || process.env.GEV_MINE_PORT) || 4180;

const PRODUCE_TIMEOUT_MS = 240_000;
const produceInFlight = new Set();

function tail(value, max = 4_000) {
  const text = String(value || '').trim();
  return text.length > max ? `…${text.slice(-max)}` : text;
}

function latestDeliverable(root, agentId, since) {
  try {
    const file = path.join(root, '.gev', 'starnet', 'city-runs', 'index.json');
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rows = (Array.isArray(index?.deliverables) ? index.deliverables : [])
      .filter((row) => String(row?.agentId || '') === agentId)
      .map((row) => ({ ...row, atMs: Date.parse(String(row?.at || '')) || 0 }))
      .filter((row) => !since || row.atMs >= since)
      .sort((left, right) => right.atMs - left.atMs);
    return rows[0] || null;
  } catch {
    return null;
  }
}

function runProductionAgent({ root, workspace, agentId, model }) {
  return new Promise((resolve) => {
    const script = path.join(root, 'services', 'starnet', 'migrations', 'driveCity.mjs');
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(process.execPath, [script, '--agents', agentId, '--model', model], {
      cwd: root,
      env: {
        ...process.env,
        STARNET_WORKSPACE: workspace,
        STARNET_HARNESS: process.env.STARNET_HARNESS || 'http://127.0.0.1:8787',
        STARNET_API_TOKEN: process.env.STARNET_API_TOKEN || 'sextant-dev-token',
      },
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PRODUCE_TIMEOUT_MS);
    child.stdout.on('data', (chunk) => {
      stdout = `${stdout}${chunk}`.slice(-12_000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-12_000);
    });
    const finish = (payload) => {
      clearTimeout(timer);
      resolve({ ...payload, stdout, stderr, startedAt, timedOut });
    };
    child.on('error', (error) => {
      finish({ ok: false, code: null, error: String(error?.message || error) });
    });
    child.on('close', (code) => {
      finish({ ok: !timedOut && code === 0, code });
    });
  });
}

/** A tiny Connect-compatible stack: `use(path?, handler)` and ordered next(). */
function createStack() {
  const layers = [];
  const stack = {
    use(mount, handler) {
      if (typeof mount === 'function') {
        handler = mount;
        mount = null;
      }
      layers.push({ mount, handler });
      return stack;
    },
    handle(req, res) {
      let index = 0;
      const next = (error) => {
        if (error) return fail(req, res, error);
        const layer = layers[index++];
        if (!layer) return notFound(req, res);
        const original = req.url || '/';
        if (layer.mount) {
          const target = original.split(/[?#]/, 1)[0];
          if (target !== layer.mount && !target.startsWith(`${layer.mount}/`))
            return next();
          req.url = original.slice(layer.mount.length) || '/';
        }
        try {
          const result = layer.handler(req, res, (failure) => {
            req.url = original;
            next(failure);
          });
          if (result && typeof result.catch === 'function')
            result.catch((failure) => {
              req.url = original;
              fail(req, res, failure);
            });
        } catch (failure) {
          req.url = original;
          fail(req, res, failure);
        }
      };
      next();
    },
  };
  return stack;
}

function sendJson(res, status, body, extraHeaders = null) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  res.end(json);
}

function fail(_req, res, error) {
  if (res.headersSent) return res.destroy();
  console.error('[starnet] route failed:', error?.stack || error);
  sendJson(res, 500, {
    error: 'StarNet a échoué sur cette route.',
    detail: String(error?.message || error).slice(0, 300),
  });
}

function notFound(req, res) {
  if (String(req.url || '').startsWith('/api/'))
    return sendJson(res, 404, { error: 'Unknown agent route' });
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

/**
 * The provider modules import the whole agent graph. Mounting them at startup
 * made `/health` wait for work no request had asked for. Each prefix now owns
 * its own loader: `/api/intel` never pays for the macro agents, and `/api/macro`
 * pays only when the macro layer is actually used. A boot pass still installs
 * them shortly after `listen` so autonomous loops keep running.
 */
const PROVIDERS = Object.freeze([
  { prefix: '/api/macro', load: () => import('./providers/macro.js').then((module) => module.macroProxy()) },
  { prefix: '/api/businesses', load: () => import('./providers/businesses.js').then((module) => module.businessesProxy()) },
  { prefix: '/api/intel', load: () => import('./providers/intel.js').then((module) => module.intelProxy()) },
  { prefix: '/api/platform', load: () => import('./providers/platform.js').then((module) => module.platformProxy()) },
  { prefix: '/api/admin', load: () => import('./providers/admin-connections.js').then((module) => module.adminConnectionsPlugin()) },
]);
const providerPromises = new Map();

function installPlugin(plugin) {
  const install = plugin.configureServer || plugin.configurePreviewServer;
  if (typeof install !== 'function')
    throw new Error(`Agent provider ${plugin.name} mounts no server hook`);
  install({ middlewares: stack, config: { root: ROOT } });
}

function ensureProvider(prefix) {
  if (!providerPromises.has(prefix)) {
    const provider = PROVIDERS.find((entry) => entry.prefix === prefix);
    if (!provider) return Promise.reject(new Error(`Unknown provider: ${prefix}`));
    providerPromises.set(
      prefix,
      Promise.resolve()
        .then(provider.load)
        .then(installPlugin)
        .catch((error) => {
          providerPromises.delete(prefix);
          throw error;
        }),
    );
  }
  return providerPromises.get(prefix);
}

function ensureProviders() {
  return Promise.all(PROVIDERS.map((provider) => ensureProvider(provider.prefix)));
}

const stack = createStack();
stack.use((req, res, next) => {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname === '/health')
    return sendJson(res, 200, {
      ok: true,
      service: 'starnet',
      role: 'starnet',
      pid: process.pid,
      uptime: Math.round(process.uptime()),
    });
  if (pathname.startsWith('/api/')) return next();
  // 4180 is the brain's API only. The single StarNet interface is the
  // harness on 8787; this process serves no page and no second dashboard.
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('StarNet 4180 sert uniquement l’API. Interface unique : http://127.0.0.1:8787/');
});

/**
 * StarNet's own read routes. They are GET-only: they observe the offices and
 * answer from measured facts; they never start an army or write a number.
 * The agent routes below keep their own same-site and owner guards.
 */
stack.use('/api/starnet', async (req, res, next) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  // POST only: the route below owns it; this read mount must not turn it into a 405.
  if (pathname === '/produce') return next();
  if (req.method !== 'GET')
    return sendJson(res, 405, {
      error: 'StarNet expose des lectures ; les commandes passent par les routes agents.',
    });
  try {
    if (pathname === '/' || pathname === '/status') {
      return sendJson(res, 200, await cachedStarNetStatus());
    }
    if (pathname === '/world' || pathname === '/goal' || pathname === '/offices') {
      const status = await cachedStarNetStatus();
      const body =
        pathname === '/world'
          ? status.world
          : pathname === '/goal'
            ? status.goal
            : status.offices;
      return sendJson(res, 200, body);
    }
    if (pathname === '/runtime') {
      const { runtimeStatus } = await import('../runtime/status.mjs');
      return sendJson(res, 200, runtimeStatus({ root: ROOT }));
    }
    if (pathname === '/factions') {
      const { factionRoster } = await import('./core/registry.js');
      return sendJson(
        res,
        200,
        factionRoster({
          root: ROOT,
          query: url.searchParams.get('q') || '',
          limit: url.searchParams.get('limit'),
        }),
      );
    }
    if (pathname === '/armies') {
      const { armyRoster } = await import('./core/registry.js');
      return sendJson(res, 200, armyRoster({ root: ROOT }));
    }
    if (pathname === '/systems') {
      const { systemInventory } = await import('./core/registry.js');
      return sendJson(res, 200, systemInventory({ root: ROOT }));
    }
    if (pathname === '/crew') {
      const { crewRoster } = await import('./core/crew.js');
      return sendJson(res, 200, crewRoster({ root: ROOT }));
    }
    if (pathname === '/chantier') {
      const { chantierInventory } = await import('./core/chantier.js');
      return sendJson(res, 200, await chantierInventory({ root: ROOT }));
    }
    if (pathname === '/production') {
      // Le tableau de bord est une page statique du harness StarNet (8787) ;
      // cette lecture est la seule à accepter cette origine locale, sans jeton.
      const origin = String(req.headers.origin || '');
      const allowed = origin === 'http://127.0.0.1:8787' || origin === 'http://localhost:8787';
      const { productionDashboard } = await import('./core/production.js');
      return sendJson(
        res,
        200,
        productionDashboard({ root: ROOT }),
        allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : null,
      );
    }
    if (pathname === '/city') {
      const { citySnapshot } = await import('./core/city.js');
      return sendJson(res, 200, citySnapshot({ root: ROOT }));
    }
    if (pathname === '/city/ask') {
      const { answerCity, citySnapshot } = await import('./core/city.js');
      const city = citySnapshot({ root: ROOT });
      return sendJson(res, 200, {
        question: url.searchParams.get('q') || '',
        asOf: city.asOf,
        ...answerCity(url.searchParams.get('q') || '', city),
      });
    }
    if (pathname === '/atlas/cockpit') {
      const { atlasCockpitSnapshot } = await import('./core/atlasCockpit.js');
      return sendJson(res, 200, atlasCockpitSnapshot({ root: ROOT }));
    }
    if (pathname === '/roadmap') {
      const file = path.join(ROOT, 'data', 'starnet', 'roadmap.json');
      try {
        const roadmap = JSON.parse(fs.readFileSync(file, 'utf8'));
        return sendJson(res, 200, {
          ...roadmap,
          servedAt: new Date().toISOString(),
          source: {
            ...(roadmap.source || {}),
            textFile: path.join(ROOT, 'docs', 'ATLAS-STARNET-DOSSIER.txt'),
          },
        });
      } catch (error) {
        return sendJson(res, 503, {
          error: 'La feuille de route ATLAS / StarNet est absente ou illisible.',
          detail: String(error?.message || error).slice(0, 240),
          file: 'data/starnet/roadmap.json',
        });
      }
    }
    if (pathname === '/ask') {
      const status = await cachedStarNetStatus();
      const question = url.searchParams.get('q') || 'Où en est l’objectif ?';
      const { answerWorld } = await import('./core/world.js');
      return sendJson(res, 200, {
        question,
        asOf: status.asOf,
        ...answerWorld(question, status.world),
      });
    }
    return sendJson(res, 404, { error: 'Unknown StarNet route' });
  } catch (error) {
    return fail(req, res, error);
  }
});

/**
 * POST /api/starnet/city/rate — le propriétaire approuve un livrable.
 *
 * La note ne fabrique pas d'XP : elle transmet le verdict réel au ledger du
 * harness (`/api/growth/ratings`), qui vérifie que le run existe et que
 * l'agent est bien l'auteur. Le navigateur ne voit jamais le jeton local.
 */
stack.use(async (req, res, next) => {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname !== '/api/starnet/city/rate') return next();
  if (req.method !== 'POST')
    return sendJson(res, 405, { error: 'POST attendu.' });
  let body = null;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    return sendJson(res, 400, { error: 'Corps JSON illisible.' });
  }
  const runId = String(body?.runId || '').trim();
  const verdict = String(body?.verdict || 'great').trim();
  if (!runId) return sendJson(res, 400, { error: 'runId requis.' });
  if (!['great', 'ok', 'miss'].includes(verdict))
    return sendJson(res, 400, { error: 'verdict inconnu.' });
  const save = (() => {
    try {
      return JSON.parse(
        fs.readFileSync(path.join(ROOT, '.starnet-workspace', 'agent.save.json'), 'utf8'),
      );
    } catch {
      return null;
    }
  })();
  const epoch = Math.max(1, Math.floor(Number(save?.doc?.agent?.createdAt) || 1));
  const token = process.env.STARNET_API_TOKEN || 'sextant-dev-token';
  try {
    const response = await fetch('http://127.0.0.1:8787/api/growth/ratings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://127.0.0.1:8787',
        'X-StarNet-Token': token,
      },
      body: JSON.stringify({ runId, verdict, epoch }),
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      const { clearCityCache } = await import('./core/city.js');
      clearCityCache();
    }
    return sendJson(res, response.status, payload);
  } catch (error) {
    return sendJson(res, 503, {
      error: 'Le harness StarNet ne répond pas au verdict.',
      detail: String(error?.message || error).slice(0, 240),
    });
  }
});

/*
 * POST /api/starnet/produce — fait produire UNE cellule réelle.
 *
 * La production ne simule pas un run : elle appelle le même chemin que
 * `migrations/driveCity.mjs`, qui envoie la mission bornée au harness local
 * (`POST /api/run`), attend le texte, puis écrit un livrable tracé avec son
 * runId. La route ne rend `ok` que lorsqu’un nouveau livrable existe.
 */
stack.use(async (req, res, next) => {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname !== '/api/starnet/produce') return next();
  if (req.method !== 'POST')
    return sendJson(res, 405, { error: 'POST attendu.' });
  let body = null;
  try {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 16_384) throw new Error('corps trop grand');
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch (error) {
    return sendJson(res, 400, { error: `Corps JSON illisible : ${error?.message || error}` });
  }
  const agentId = String(body?.agentId || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(agentId))
    return sendJson(res, 400, { error: 'agentId invalide.' });
  const model = String(
    body?.model ||
      process.env.FREEBUFF_MODEL ||
      (process.env.FREEBUFF_API_KEY
        ? 'deepseek-v4.1-flash'
        : process.env.GEV_AI_MODEL) ||
      'nvidia/nemotron-3-ultra-550b-a55b',
  ).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/\/-]{0,119}$/.test(model))
    return sendJson(res, 400, { error: 'modèle invalide.' });
  if (produceInFlight.size)
    return sendJson(res, 409, {
      error: 'Une production est déjà en cours sur cette station.',
      agentId: [...produceInFlight][0],
    });
  const workspace =
    process.env.STARNET_WORKSPACE || path.join(ROOT, '.starnet-workspace');
  let roster = null;
  try {
    roster = JSON.parse(fs.readFileSync(path.join(workspace, 'agent.roster.json'), 'utf8'));
  } catch {
    return sendJson(res, 503, { error: 'Roster StarNet illisible : impossible de produire.' });
  }
  const row = (Array.isArray(roster?.agents) ? roster.agents : []).find(
    (agent) => String(agent?.agentId || '') === agentId,
  );
  if (!row)
    return sendJson(res, 404, { error: `Agent ${agentId} absent du roster StarNet.` });
  produceInFlight.add(agentId);
  const startedAt = Date.now();
  try {
    const result = await runProductionAgent({
      root: ROOT,
      workspace,
      agentId,
      model,
    });
    const deliverable = latestDeliverable(ROOT, agentId, startedAt - 1_000);
    if (!result.ok || !deliverable) {
      return sendJson(res, 502, {
        ok: false,
        agentId,
        model,
        produced: false,
        error: result.timedOut
          ? 'Le run a dépassé le temps de production (240 s).'
          : 'Le run est terminé sans nouveau livrable tracé.',
        run: { code: result.code ?? null, ms: Date.now() - startedAt },
        stdout: tail(result.stdout),
        stderr: tail(result.stderr),
      });
    }
    const { clearCityCache } = await import('./core/city.js');
    clearCityCache();
    return sendJson(res, 200, {
      ok: true,
      agentId,
      name: row.name || agentId,
      model,
      produced: true,
      deliverable,
      run: { code: result.code ?? 0, ms: Date.now() - startedAt },
      stdout: tail(result.stdout, 2_000),
      stderr: tail(result.stderr, 1_000),
    });
  } catch (error) {
    return sendJson(res, 500, {
      ok: false,
      agentId,
      error: String(error?.message || error).slice(0, 500),
    });
  } finally {
    produceInFlight.delete(agentId);
  }
});

stack.use(async (req, res, next) => {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  const provider = PROVIDERS.find(
    (entry) => pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`),
  );
  if (!provider) return next();
  await ensureProvider(provider.prefix);
  return next();
});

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

import http from 'node:http';
import { admitSelfOrigin } from './common/same-site.js';

/**
 * The socle's only door to the agents.
 *
 * The globe still reads agent-produced layers and opens the business panels,
 * but it no longer imports, starts or embeds a single agent module: every
 * `/api/macro`, `/api/businesses`, `/api/intel`, `/api/platform`, `/api/starnet`
 * and connection console request is forwarded to `services/starnet`. If that
 * service is down the answer is an explicit 503 naming it — never an empty
 * layer that would read as "no data in the world".
 */

const STARNET_PREFIXES = Object.freeze([
  '/api/starnet',
  '/api/macro',
  '/api/businesses',
  '/api/intel',
  '/api/platform',
  '/api/admin/connections',
]);

// Mandates are served by the Atlas HTTP plugin (scripts/atlas-http.mjs); this
// proxy must leave that exact route to it.
const ATLAS_OWNED_PATHS = new Set(['/api/starnet/mandate']);

const PIPELINE_PREFIXES = Object.freeze(['/api/pipeline']);

function pathOf(url) {
  return String(url || '/').split(/[?#]/, 1)[0];
}

function matchesPrefix(url, prefix) {
  const path = pathOf(url);
  return path === prefix || path.startsWith(`${prefix}/`);
}

function targetFor(url, starnetUrl, pipelineUrl) {
  if (ATLAS_OWNED_PATHS.has(pathOf(url))) return null;
  if (PIPELINE_PREFIXES.some((prefix) => matchesPrefix(url, prefix)))
    return pipelineUrl;
  if (STARNET_PREFIXES.some((prefix) => matchesPrefix(url, prefix)))
    return starnetUrl;
  return null;
}

function unavailable(res, service) {
  const body = JSON.stringify({
    error:
      service === 'starnet'
        ? 'StarNet est indisponible : les bureaux ne répondent pas.'
        : 'Le pipeline de données est indisponible.',
    code:
      service === 'starnet' ? 'STARNET_UNAVAILABLE' : 'PIPELINE_UNAVAILABLE',
    service,
  });
  res.writeHead(503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function forward(req, res, target, service) {
  const base = new URL(target);
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  delete headers['proxy-connection'];
  delete headers['transfer-encoding'];
  // StarNet's same-site gate compares Origin with its own Host. This hop is
  // server-to-server and has already passed the socle's gate below, so the
  // origin is rewritten to the target that will actually receive it. The
  // browser's Referer names the public origin and would then contradict the
  // rewritten Origin, so it does not travel with the hop.
  headers.origin = base.origin;
  delete headers.referer;
  headers['sec-fetch-site'] = 'same-origin';
  const upstream = http.request(
    {
      protocol: base.protocol,
      hostname: base.hostname,
      port: base.port,
      method: req.method,
      path: req.url,
      headers,
      timeout: 180_000,
    },
    (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on('timeout', () => {
    upstream.destroy(new Error('starnet timeout'));
  });
  upstream.on('error', () => {
    if (!res.headersSent) unavailable(res, service);
    else res.destroy();
  });
  req.pipe(upstream);
}

/** @returns {import('vite').Plugin} */
export function agentServicesProxy({
  starnetUrl = process.env.GEV_STARNET_URL ||
    process.env.GEV_MINE_URL ||
    'http://127.0.0.1:4180',
  pipelineUrl = process.env.GEV_PIPELINE_URL || 'http://127.0.0.1:4190',
} = {}) {
  const install = (server) => {
    server.middlewares.use((req, res, next) => {
      const target = targetFor(req.url, starnetUrl, pipelineUrl);
      if (!target) return next();
      // Keep browsers honest: only a request the page of this app made may
      // reach the agents, exactly as when they were mounted in this process.
      // Behind a tunnel that is the browser's `Sec-Fetch-Site: same-origin`
      // testimony (the tunnel rewrites Host, so the origin cannot be compared
      // with it); cross-site, originless and foreign-origin calls stay 403.
      if (admitSelfOrigin(req, res)) return undefined;
      const service = target === pipelineUrl ? 'pipeline' : 'starnet';
      return forward(req, res, target, service);
    });
  };
  return {
    name: 'agent-services-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

#!/usr/bin/env node
/**
 * Fast liveness edge for StarNet.
 *
 * StarNet's read routes can legitimately spend seconds in the 59 M-row book.
 * A single-threaded Node process then cannot answer `/health` even though the
 * route itself contains no query: the event loop is busy in another handler.
 * This tiny edge owns port 4180, answers `/health` locally in microseconds and
 * streams every other request to the agent API on 4181. It holds no SQLite
 * handle, so it can never keep a write lock or delay the data pipeline.
 */

import http from 'node:http';

const PORT = Number(process.env.STARNET_EDGE_PORT) || 4180;
const UPSTREAM_PORT = Number(process.env.STARNET_API_PORT) || 4181;
const HOST = process.env.STARNET_EDGE_HOST || '127.0.0.1';

function json(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

const server = http.createServer((req, res) => {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname === '/health') {
    return json(res, 200, {
      ok: true,
      service: 'starnet',
      role: 'starnet',
      edge: true,
      pid: process.pid,
      uptime: Math.round(process.uptime()),
      upstream: UPSTREAM_PORT,
    });
  }
  const upstream = http.request(
    {
      host: HOST,
      port: UPSTREAM_PORT,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `${HOST}:${UPSTREAM_PORT}` },
    },
    (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on('error', (error) => {
    if (res.headersSent) return res.destroy();
    json(res, 503, {
      ok: false,
      error: 'StarNet upstream indisponible',
      detail: String(error?.message || error).slice(0, 200),
    });
  });
  req.pipe(upstream);
});

server.listen(PORT, HOST, () => {
  console.log(
    `[starnet-edge] /health sur http://${HOST}:${PORT} — API StarNet sur ${HOST}:${UPSTREAM_PORT}`,
  );
});

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}

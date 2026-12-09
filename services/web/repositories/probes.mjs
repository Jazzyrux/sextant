/**
 * Couche 1 — sonder un service interne. Ne lève jamais, plafonne le temps.
 */

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

/**
 * Probe one internal service. Never throws, never takes longer than the timeout.
 *
 * `fetch` cannot reach some ports: the WHATWG blocked-port list includes 4190,
 * La Source's port, so it throws `TypeError: bad port` before opening a socket
 * and `/health` reported a running service as down. `node:http` has no such
 * list, so the probe uses it.
 */
export async function probe(name, baseUrl) {
  const url = String(baseUrl || '').trim();
  if (!url) return { name, status: 'not-configured' };
  let target;
  try {
    target = new URL(`${url.replace(/\/+$/, '')}/health`);
  } catch (error) {
    return { name, status: 'down', url, error: error?.name ?? 'error' };
  }
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((done) => {
    const req = send(
      target,
      { headers: { accept: 'application/json' }, timeout: 800 },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size <= 1_000_000) chunks.push(chunk);
        });
        res.on('end', () => {
          if (!(res.statusCode >= 200 && res.statusCode < 300))
            return done({ name, status: 'down', url: target.href, http: res.statusCode });
          let body = null;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            // A non-JSON health body says the service is up, nothing more.
          }
          done({
            name,
            status: 'up',
            url: target.href,
            service: body?.service ?? null,
            version: body?.version ?? null,
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (error) =>
      done({ name, status: 'down', url: target.href, error: error?.name ?? 'error' }),
    );
    req.end();
  });
}

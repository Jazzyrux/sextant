/**
 * Couche 1 — sonder un service interne. Ne lève jamais, plafonne le temps.
 *
 * Le dernier contact réussi de chaque service est retenu en mémoire : la page
 * d'état dit « éteint » avec l'heure du dernier contact, pas « éteint » sans
 * histoire. Un redémarrage du processus web repart sans contact connu, ce qui
 * est la vérité de ce processus-là.
 */

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** Dernier contact réussi, par nom de service : ISO 8601. */
const lastContacts = new Map();

/** Heure du dernier contact réussi avec ce service, ou null. */
export function lastContactOf(name) {
  return lastContacts.get(name) ?? null;
}

/** Enregistre un contact réussi et rend son horodatage. */
function recordContact(name) {
  const at = new Date().toISOString();
  lastContacts.set(name, at);
  return at;
}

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
  const checkedAt = new Date().toISOString();
  if (!url)
    return { name, status: 'not-configured', checkedAt, lastContactAt: lastContactOf(name) };
  let target;
  try {
    target = new URL(`${url.replace(/\/+$/, '')}/health`);
  } catch (error) {
    return {
      name,
      status: 'down',
      url,
      error: error?.name ?? 'error',
      checkedAt,
      lastContactAt: lastContactOf(name),
    };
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
            return done({
              name,
              status: 'down',
              url: target.href,
              http: res.statusCode,
              checkedAt,
              lastContactAt: lastContactOf(name),
            });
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
            checkedAt,
            lastContactAt: recordContact(name),
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (error) =>
      done({
        name,
        status: 'down',
        url: target.href,
        error: error?.name ?? 'error',
        checkedAt,
        lastContactAt: lastContactOf(name),
      }),
    );
    req.end();
  });
}

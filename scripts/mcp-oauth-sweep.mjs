/**
 * Balayage OAuth des hôtes MCP, par vagues concurrentes.
 *
 * Trois phases, séparables par un drapeau :
 *
 *   --probe        interroge /.well-known/oauth-protected-resource et les
 *                  métadonnées du serveur d'autorisation de chaque hôte
 *   --register     inscrit Sextant comme client là où l'inscription est publiée
 *   --credentials  tente le grant `client_credentials`, le seul qui ne demande
 *                  la session de personne
 *
 * Le balayage n'ouvre aucune page et ne crée aucun compte : il ne parle que le
 * protocole. Les jetons éventuellement obtenus vont dans le coffre chiffré via
 * `saveMcpToken`, jamais dans le rapport.
 *
 * Usage : node scripts/mcp-oauth-sweep.mjs --probe --register --credentials
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = new Set(process.argv.slice(2));
const CONCURRENCY = Number(process.env.GEV_SWEEP_CONCURRENCY) || 24;
const TIMEOUT_MS = Number(process.env.GEV_SWEEP_TIMEOUT_MS) || 6_000;
const REPORT = '.gev/mcp-oauth-sweep.json';
const REQUESTS = '.gev/credentials/mcp-requests.json';

const { discoverOAuth, registerClient, clientCredentialsToken } = await import(
  '../services/starnet/agents/mcpOAuth.js'
);

function hosts() {
  if (!existsSync(REQUESTS)) return [];
  const parsed = JSON.parse(readFileSync(REQUESTS, 'utf8'));
  return (Array.isArray(parsed.hosts) ? parsed.hosts : []).map((row) => row.host);
}

/** Run `worker` over `items` with at most `limit` in flight. */
async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

const previous = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : {};
const report = {
  at: Date.now(),
  hosts: previous.hosts || {},
};

const list = hosts();
console.log(`${list.length} hôte(s) dans la liste, ${CONCURRENCY} requêtes en parallèle`);

if (args.has('--probe')) {
  const started = Date.now();
  const probed = await pool(list, CONCURRENCY, async (host) => {
    const discovery = await discoverOAuth(host);
    const metadata = discovery.metadata || {};
    return {
      host,
      issuer: discovery.issuer,
      scopes: discovery.scopes,
      authorize: metadata.authorization_endpoint || null,
      token: metadata.token_endpoint || null,
      registration: metadata.registration_endpoint || null,
      grants: metadata.grant_types_supported || null,
    };
  });
  for (const row of probed) report.hosts[row.host] = { ...(report.hosts[row.host] || {}), ...row };
  const withRegistration = probed.filter((row) => row.registration).length;
  const withAuthorize = probed.filter((row) => row.authorize).length;
  console.log(
    `probe: ${probed.length} interrogés en ${Math.round((Date.now() - started) / 1000)}s · ` +
      `${withAuthorize} publient une autorisation · ${withRegistration} publient une inscription client`,
  );
}

if (args.has('--register')) {
  const targets = Object.values(report.hosts).filter(
    (row) => row.registration && !row.clientId,
  );
  const started = Date.now();
  const done = await pool(targets, Math.min(CONCURRENCY, 12), async (row) => {
    const result = await registerClient({ host: row.host });
    return { host: row.host, ok: result.ok, reason: result.reason || null };
  });
  let ok = 0;
  for (const row of done) {
    const slot = report.hosts[row.host] || {};
    slot.registeredAt = row.ok ? Date.now() : null;
    slot.registrationError = row.ok ? null : row.reason;
    slot.clientId = row.ok ? true : slot.clientId || false;
    report.hosts[row.host] = slot;
    if (row.ok) ok += 1;
  }
  console.log(
    `register: ${ok}/${targets.length} client(s) enregistré(s) en ` +
      `${Math.round((Date.now() - started) / 1000)}s`,
  );
}

if (args.has('--credentials')) {
  const targets = Object.values(report.hosts).filter((row) => row.clientId && row.token);
  const started = Date.now();
  const done = await pool(targets, Math.min(CONCURRENCY, 10), async (row) => {
    const result = await clientCredentialsToken({ host: row.host });
    return { host: row.host, ok: result.ok, reason: result.reason || null };
  });
  const obtained = done.filter((row) => row.ok);
  for (const row of done) {
    const slot = report.hosts[row.host] || {};
    slot.clientCredentials = row.ok ? 'token' : String(row.reason || 'refus').slice(0, 120);
    report.hosts[row.host] = slot;
  }
  console.log(
    `credentials: ${obtained.length}/${targets.length} jeton(s) obtenu(s) sans session en ` +
      `${Math.round((Date.now() - started) / 1000)}s` +
      (obtained.length ? ` — ${obtained.map((row) => row.host).join(', ')}` : ''),
  );
}

// A readable report, with no secret in it.
report.generatedAt = new Date().toISOString();
writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
const rows = Object.values(report.hosts);
console.log(
  `rapport ${REPORT} : ${rows.length} hôtes · ${rows.filter((row) => row.clientId).length} clients · ` +
    `${rows.filter((row) => row.clientCredentials === 'token').length} jetons`,
);

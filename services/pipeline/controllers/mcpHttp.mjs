/* Couche 4 — les routes du MCP maison. Transport seulement, aucune règle métier.
 *
 * Le même serveur (`mcp/sextant-3d/server.mjs`) répond sur deux transports :
 *   - stdio, lancé par un client : inchangé ;
 *   - HTTP Streamable, ici, sous la clé d'en-tête du pipeline.
 *
 * Streamable HTTP, sans session à tenir côté serveur : une requête POST porte
 * un message JSON-RPC (ou un tableau), la réponse est un corps JSON. Une
 * notification (sans `id`) reçoit `202` sans corps. `initialize` rend un
 * `Mcp-Session-Id` que le client peut renvoyer ; le serveur ne s'en sert pas,
 * parce que ses outils ne tiennent aucun état de session.
 */

import { randomUUID } from 'node:crypto';

import {
  SERVER_INFO,
  handle,
  listResources,
  listTools,
} from '../../../mcp/sextant-3d/server.mjs';
import { SECRET_ENV, SECRET_HEADER, authState } from '../http/auth.mjs';
import { readBody } from '../http/json.mjs';

const SESSION_HEADER = 'mcp-session-id';

function send(res, status, body, headers = {}) {
  const json = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(json),
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(json);
}

/** 503 sans clé configurée, 401 avec une clé fausse : deux fautes distinctes. */
function refuse(res, state) {
  if (state === 'not-configured')
    return send(res, 503, {
      error: {
        code: 'mcp_secret_missing',
        message:
          `Le MCP HTTP n’est pas armé : ${SECRET_ENV} est vide. ` +
          'Définissez ce secret sur le service avant d’ouvrir la route.',
      },
    });
  return send(
    res,
    401,
    {
      error: {
        code: state === 'missing' ? 'mcp_secret_absent' : 'mcp_secret_refuse',
        message: `En-tête ${SECRET_HEADER} absent ou faux.`,
      },
    },
    { 'www-authenticate': 'Sextant realm="pipeline-mcp"' },
  );
}

function erreurInterne(id, cause) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code: -32603,
      message: 'Erreur interne du serveur MCP.',
      data: String(cause?.message ?? cause).slice(0, 300),
    },
  };
}

/** `POST /mcp` — le transport Streamable HTTP. */
export async function mcpStreamable(req, res) {
  const state = authState(req);
  if (state !== 'ok') return refuse(res, state);

  const body = await readBody(req);
  const messages = (Array.isArray(body) ? body : [body]).filter(
    (message) => message && typeof message === 'object' && !Array.isArray(message),
  );
  if (!messages.length)
    return send(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32700,
        message: 'JSON-RPC illisible : un objet ou un tableau d’objets attendu.',
      },
    });

  const requetes = messages.filter((message) => message.id !== undefined);
  if (!requetes.length) {
    // Notifications (`notifications/initialized`, réponses du client) : rien à
    // rendre, et le protocole demande un `202` sans corps.
    if (messages.every((message) => typeof message.method === 'string')) {
      res.writeHead(202, { 'cache-control': 'no-store' });
      return res.end();
    }
    return send(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Requête invalide : method ou id attendu.' },
    });
  }

  const reponses = [];
  for (const message of requetes) {
    try {
      reponses.push(await handle(message));
    } catch (cause) {
      reponses.push(erreurInterne(message.id, cause));
    }
  }

  const headers = {};
  if (requetes.some((message) => message.method === 'initialize'))
    headers[SESSION_HEADER] = randomUUID();

  return send(
    res,
    200,
    Array.isArray(body) ? reponses : reponses[0],
    headers,
  );
}

function resume(texte, max = 150) {
  const phrase = String(texte || '').trim().split(/(?<=\.)\s/)[0];
  return phrase.length > max ? `${phrase.slice(0, max - 1)}…` : phrase;
}

function origine(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (!host) return 'http://127.0.0.1:' + (process.env.PORT || 4190);
  const proto =
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() ||
    'http';
  return `${proto}://${host}`;
}

function page(req) {
  const base = origine(req);
  const outils = listTools();
  const ressources = listResources();
  const lignes = outils
    .map((outil) => `| \`${outil.name}\` | ${resume(outil.description)} |`)
    .join('\n');
  const rs = ressources
    .map((ressource) => `| \`${ressource.uri}\` | ${resume(ressource.description, 100)} |`)
    .join('\n');

  return `# ${SERVER_INFO.name} ${SERVER_INFO.version} — MCP de Sextant / ATLAS

Serveur MCP de ce dépôt, servi en **HTTP Streamable** par le service \`pipeline\`.

- Transport : HTTP Streamable (JSON-RPC 2.0). Un \`POST\` porte un message, ou un
  tableau de messages ; la réponse est un corps JSON. Une notification (sans
  \`id\`) reçoit \`202\` sans corps. \`initialize\` rend un \`Mcp-Session-Id\`.
- Endpoint : \`${base}/mcp\`
- Auth : en-tête \`${SECRET_HEADER}: <secret>\` (ou \`Authorization: Bearer <secret>\`).
  Le secret est la variable \`${SECRET_ENV}\` du service. Sans elle, la route
  répond \`503\` ; avec un secret faux, \`401\`.
- Même serveur en stdio : \`node mcp/sextant-3d/server.mjs\`.

## Outils (${outils.length})

| Outil | Rôle |
| --- | --- |
${lignes}

## Ressources

| URI | Contenu |
| --- | --- |
${rs}

## Appeler

\`\`\`sh
curl -sS ${base}/mcp \\
  -H "${SECRET_HEADER}: $${SECRET_ENV}" \\
  -H 'content-type: application/json' \\
  -H 'accept: application/json, text/event-stream' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'

curl -sS ${base}/mcp \\
  -H "${SECRET_HEADER}: $${SECRET_ENV}" \\
  -H 'content-type: application/json' \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"coffre_contexte","arguments":{}}}'
\`\`\`

Un client MCP (Claude Code, Codex, un poste distant) se configure sur le même
endpoint, avec le même en-tête. Les outils \`coffre_*\` lisent le coffre
\`obsidian/\` embarqué dans l'image ; \`revit_*\` restent \`injoignable\` tant
qu'aucun pont Revit n'est publié.
`;
}

/** `GET /mcp` — la page de description, lisible par un agent comme par un humain. */
export function mcpDescription(req, res) {
  const accept = String(req.headers.accept || '');
  // Un client qui vient ouvrir un flux SSE reçoit un refus explicite : ce
  // serveur ne pousse rien de lui-même.
  if (
    accept.includes('text/event-stream') &&
    !accept.includes('*/*') &&
    !accept.includes('text/html') &&
    !accept.includes('text/markdown')
  )
    return send(
      res,
      405,
      {
        error: {
          code: 'sse_non_supporte',
          message: 'Ce serveur MCP ne pousse aucun flux : POST /mcp suffit.',
        },
      },
      { allow: 'POST' },
    );

  const markdown = page(req);
  res.writeHead(200, {
    'content-type': 'text/markdown; charset=utf-8',
    'content-length': Buffer.byteLength(markdown),
    'cache-control': 'no-store',
  });
  res.end(markdown);
}

/** Toute autre méthode sur `/mcp` : rien à supprimer, rien à modifier. */
export function mcpMethodNotAllowed(req, res) {
  return send(res, 405, {
    error: {
      code: 'method_not_allowed',
      message: `Méthode ${req.method} refusée sur /mcp.`,
      allowed: ['GET', 'POST'],
    },
  });
}

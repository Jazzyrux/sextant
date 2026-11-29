#!/usr/bin/env node
/**
 * Transport stdio du MCP maison du pipeline.
 *
 *   node services/pipeline/mcp-stdio.mjs [--starnet http://127.0.0.1:4180]
 *
 * Le même serveur que la route HTTP, pour Claude Code, Codex ou un autre
 * projet. Les diagnostics restent sur stderr ; stdout ne porte que le JSON-RPC.
 */

import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { createPipelineMcp } from './mcp.mjs';

const STARNET_URL = (
  process.env.GEV_STARNET_URL ||
  process.env.GEV_MINE_URL ||
  'http://127.0.0.1:4180'
).replace(/\/+$/, '');
const SEXTANT_URL = (
  process.env.GEV_SEXTANT_URL || 'http://127.0.0.1:4173'
).replace(/\/+$/, '');

/** Un client StarNet pour une base donnée (le transport stdio peut changer). */
export function makeAskStarNet(baseUrl) {
  const base = String(baseUrl || STARNET_URL).replace(/\/+$/, '');
  return async function ask(pathname, options = {}) {
    const response = await fetch(`${base}${pathname}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        'Sec-Fetch-Site': 'same-origin',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs || 90_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        payload.error || `StarNet a répondu HTTP ${response.status}`,
      );
    return payload;
  };
}

export const askStarNet = makeAskStarNet(STARNET_URL);

/** Le client JSON des fournisseurs servis par l'application Sextant. */
export function makeAskSextant(baseUrl) {
  const base = String(baseUrl || SEXTANT_URL).replace(/\/+$/, '');
  return async function ask(pathname, options = {}) {
    const response = await fetch(`${base}${pathname}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Origin: base,
        'Sec-Fetch-Site': 'same-origin',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs || 90_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        payload.error || `Sextant a répondu HTTP ${response.status}`,
      );
    return payload;
  };
}

export const askSextant = makeAskSextant(SEXTANT_URL);

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--starnet' && argv[index + 1])
      options.starnet = argv[(index += 1)];
    else if (argv[index] === '--sextant' && argv[index + 1])
      options.sextant = argv[(index += 1)];
    else throw new Error(`Argument inconnu : ${argv[index]}`);
  }
  return options;
}

export async function servePipelineStdio({
  input = process.stdin,
  output = process.stdout,
  server,
  log = () => {},
} = {}) {
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();
  for await (const line of lines) {
    if (!line.trim()) continue;
    const work = (async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON illisible' } })}\n`,
        );
        return;
      }
      const described =
        message?.method === 'tools/call'
          ? `tools/call ${message.params?.name}`
          : message?.method;
      if (described) log(described);
      const response = await server.handle(message);
      if (response) output.write(`${JSON.stringify(response)}\n`);
    })();
    pending.add(work);
    work.finally(() => pending.delete(work));
  }
  await Promise.all(pending);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const server = createPipelineMcp({
      askStarNet: options.starnet
        ? makeAskStarNet(options.starnet)
        : askStarNet,
      askSextant: options.sextant
        ? makeAskSextant(options.sextant)
        : askSextant,
    });
    console.error(
      `Pipeline MCP ${server.serverInfo.name} ${server.serverInfo.version} · StarNet ${STARNET_URL}`,
    );
    await servePipelineStdio({
      server,
      log: (line) => console.error(`<- ${line}`),
    });
  } catch (error) {
    console.error(error?.message || error);
    process.exitCode = 1;
  }
}

/**
 * Accès disque et processus de la production — couche 1 : lire, lancer,
 * collecter. Aucune décision : le service juge ce que ces faits valent.
 */

import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { PRODUCE_TIMEOUT_MS, ROOT } from '../config.mjs';

export function workspaceRoot() {
  return process.env.STARNET_WORKSPACE || path.join(ROOT, '.starnet-workspace');
}

export function readRoster() {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(workspaceRoot(), 'agent.roster.json'), 'utf8'),
    );
  } catch {
    return null;
  }
}

/** L'époque du save, lue là où le harness l'écrit. */
export function readAgentEpoch() {
  try {
    const save = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, '.starnet-workspace', 'agent.save.json'),
        'utf8',
      ),
    );
    return Math.max(1, Math.floor(Number(save?.doc?.agent?.createdAt) || 1));
  } catch {
    return 1;
  }
}

export function receiptForRun(ticket,agentId,mandate) {
  try {
    if (!/^[0-9a-f-]{36}$/.test(ticket)) return null;
    const file = path.join(ROOT,'.gev','starnet','city-runs',ticket+'.receipt.json');
    const entry = JSON.parse(fs.readFileSync(file,'utf8'));
    if (!entry.runId || entry.ticket!==ticket || entry.agentId!==agentId ||
        entry.taskId!==mandate?.taskId || entry.missionId!==mandate?.missionId ||
        !/^\.gev\/starnet\/city-runs\/[a-z0-9_.-]+\.md$/i.test(entry.file)) return null;
    const data = fs.readFileSync(path.resolve(ROOT,entry.file));
    return createHash('sha256').update(data).digest('hex')===entry.sha256 ? entry : null;
  } catch { return null; }
}

export function runProductionAgent({ agentId, model, mandate }) {
  const ticket = randomUUID();
  return new Promise((resolve) => {
    const script = path.join(
      ROOT,
      'services',
      'starnet',
      'migrations',
      'driveCity.mjs',
    );
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(
      process.execPath,
      [script, '--agents', agentId, '--model', model],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          ATLAS_RUN_TICKET: ticket,
          ATLAS_IDENTITIES: '',
          ATLAS_JOB: mandate ? JSON.stringify(mandate) : '',
          STARNET_WORKSPACE: workspaceRoot(),
          STARNET_HARNESS:
            process.env.STARNET_HARNESS || 'http://127.0.0.1:8787',
          STARNET_API_TOKEN:
            process.env.STARNET_API_TOKEN || 'sextant-dev-token',
        },
        windowsHide: true,
      },
    );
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
      resolve({ ...payload, ticket, stdout, stderr, startedAt, timedOut });
    };
    child.on('error', (error) => {
      finish({ ok: false, code: null, error: String(error?.message || error) });
    });
    child.on('close', (code) => {
      finish({ ok: !timedOut && code === 0, code });
    });
  });
}

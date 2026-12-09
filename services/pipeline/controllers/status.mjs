/* Couche 4 — contrôleurs d'état et d'ingestion. Aucune règle métier. */

import { WORKER } from '../config.mjs';
import { sendJson } from '../http/json.mjs';
import { serveStatic } from '../http/static.mjs';
import {
  cnpjCount,
  ingestionLogTail,
  ingestionSnapshot,
} from '../services/ingestion.mjs';
import { pipelineLog, pipelineStatus } from '../services/status.mjs';

export function health(req, res) {
  return sendJson(res, 200, {
    ok: true,
    service: 'pipeline',
    pid: process.pid,
    uptime: Math.round(process.uptime()),
    worker: WORKER,
  });
}

export async function status(req, res) {
  return sendJson(res, 200, await pipelineStatus());
}

export function log(req, res, url) {
  return sendJson(res, 200, pipelineLog(Number(url.searchParams.get('lines')) || 40));
}

export function ingestion(req, res) {
  return sendJson(res, 200, ingestionSnapshot());
}

export function ingestionLog(req, res, url) {
  return sendJson(res, 200, ingestionLogTail(Number(url.searchParams.get('lines')) || 18));
}

export async function ingestionCount(req, res) {
  try {
    return sendJson(res, 200, await cnpjCount());
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'COUNT_FAILED',
    });
  }
}

export function ingestionPage(req, res) {
  return serveStatic(req, res, '/ingestion.html');
}

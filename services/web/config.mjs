/**
 * Couche 5 — configuration du processus web. Aucune entrée/sortie.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
export const STARTED_AT = new Date();

/**
 * Trust this host's own public name, and nothing else. Host headers outside
 * this list still get 403 (a DNS-rebinding name must not reach the key
 * proxies). Render publishes the assigned name as RENDER_EXTERNAL_HOSTNAME, so
 * a blueprint deploy needs no host setting by hand.
 */
export function trustPlatformHostname() {
  const names = [process.env.RENDER_EXTERNAL_HOSTNAME, process.env.PUBLIC_HOSTNAME]
    .map((name) => String(name || '').trim())
    .filter(Boolean);
  if (!names.length) return;
  const configured = String(process.env.GEV_ALLOWED_HOSTS || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  process.env.GEV_ALLOWED_HOSTS = [...new Set([...configured, ...names])].join(',');
}

export function voiceState() {
  const providers = [];
  if (String(process.env.OPENAI_API_KEY || '').trim()) providers.push('openai');
  if (String(process.env.GEMINI_API_KEY || '').trim()) providers.push('gemini');
  return {
    status: providers.length ? 'ready' : 'no-key',
    providers,
    // Speech is browser WebRTC; the server only mints short-lived secrets.
    mode: 'browser-webrtc',
  };
}

export function appVersion(commit) {
  return process.env.APP_VERSION || commit;
}

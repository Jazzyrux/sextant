#!/usr/bin/env node
/**
 * Relevé mesuré du catalogue worldmonitor, couche par couche.
 *
 * Une requête réelle par adresse, puis la route de lecture d'ATLAS elle-même :
 * le relevé ne mesure pas un chemin de traverse, il mesure le chemin de
 * production. Rien n'est simulé, rien n'est déduit d'un libellé.
 *
 *   node tools/world-feeds/probe.mjs            # toutes les couches
 *   node tools/world-feeds/probe.mjs gps-jamming natural
 *
 * Sortie : une ligne par couche (état, code HTTP relevé et mesuré, taille,
 * chiffre lu). Code de sortie 1 si une couche `live` ne répond plus : c'est la
 * seule chose qui casse la promesse du registre.
 *
 * Une couche `live` est mesurée par la route elle-même, pas par une requête à
 * côté : deux requêtes vers le même hôte feraient répondre 429 à la seconde, et
 * le relevé mesurerait alors le releveur.
 */
import { createWorldFeedsHandler } from '../../server/providers/worldFeeds.js';
import { WORLD_LAYERS, worldEntry } from '../../src/worldFeeds/registry.mjs';

const USER_AGENT = 'ATLAS/0.3 (sextant; releve du catalogue)';
const TIMEOUT_MS = 45_000;
const MAX_BYTES = 32 * 1024 * 1024;

const wanted = new Set(process.argv.slice(2));
// The effective entry, not the catalogue row: a local entry that replaces a
// frozen one is what the application reads, so it is what the probe measures.
const rows = WORLD_LAYERS.map((entry) => worldEntry(entry.id)).filter(
  (entry) => wanted.size === 0 || wanted.has(entry.id),
);

/** Status and decoded size of one address, as the provider answers it now. */
async function measure(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
      redirect: 'follow',
      signal: controller.signal,
    });
    const body = await response.arrayBuffer();
    return { http: response.status, bytes: body.byteLength };
  } catch (error) {
    return {
      http: null,
      bytes: null,
      error: error?.message || 'requete echouee',
    };
  } finally {
    clearTimeout(timer);
  }
}

const handler = createWorldFeedsHandler();
async function read(id) {
  let status = 0;
  let payload = {};
  const res = {
    writeHead(code) {
      status = code;
    },
    end(text) {
      payload = JSON.parse(text);
    },
  };
  await handler.handle(
    { method: 'GET', url: `/read?id=${encodeURIComponent(id)}` },
    res,
  );
  return { status, ...payload };
}

const pad = (value, width) => String(value ?? '-').padEnd(width);
let broken = 0;

console.log(
  pad('couche', 24),
  pad('etat', 12),
  pad('releve', 8),
  pad('mesure', 8),
  pad('octets', 10),
  'lecture',
);
for (const entry of rows) {
  const claimed = entry.probe || {};
  const url = claimed.url || entry.sourceUrl || entry.sources?.[0]?.url || null;
  const measured =
    entry.access === 'live' || !url
      ? { http: null, bytes: null }
      : await measure(url);
  let reading = entry.access === 'live' ? '' : entry.reason;
  if (entry.access === 'live') {
    const result = await read(entry.id);
    reading =
      result.ok === false
        ? `ECHEC ${result.reason}`
        : `${result.count} ${result.unit || ''} · ${result.points?.length ?? 0} points`;
    if (result.ok === false) broken += 1;
  }
  console.log(
    pad(entry.id, 24),
    pad(entry.access, 12),
    pad(claimed.http, 8),
    pad(measured.http, 8),
    pad(measured.bytes ?? claimed.bytes, 10),
    reading,
  );
}

if (broken) {
  console.error(`\n${broken} couche(s) live sans reponse : le registre ment.`);
  process.exitCode = 1;
}

/**
 * Synchronise l'XP de production de la cité vers le save du harness.
 *
 * La cité écrit les volumes mesurés dans `growth-ratings.jsonl` ; la station
 * affiche le niveau lu dans `agent.save.json`. Le harness applique parfois ces
 * lignes lui-même, mais un agent créé sans `stats` peut être sauté et le
 * filigrane avance quand même. Cette passe comble uniquement l'écart :
 * `stats.xp` ne recule jamais, et aucune ligne non mesurée n'est créditée.
 *
 * Elle tourne dans le processus de l'API, pas dans le harness. Le save est
 * remplacé atomiquement ; si le harness écrit au même instant, la passe
 * suivante réapplique l'écart.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { levelForXp } from './productionLedger.js';

const DEFAULT_INTERVAL_MS = 60_000;

function workspaceOf(root, workspace) {
  const configured = workspace || process.env.STARNET_WORKSPACE || '';
  return configured ? resolve(root, configured) : join(root, '.starnet-workspace');
}

function readLines(file) {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // une ligne torn ne doit pas empêcher de lire les suivantes
    }
  }
  return rows;
}

/**
 * Applique l'écart mesuré. Retourne null si le save ou le registre manque,
 * sinon un résumé. N'écrit que s'il y a réellement un agent à créditer.
 */
export function syncProductionXp({ root = process.cwd(), workspace = null } = {}) {
  const base = workspaceOf(root, workspace);
  const saveFile = join(base, 'agent.save.json');
  const ratingsFile = join(base, 'growth-ratings.jsonl');
  if (!existsSync(saveFile) || !existsSync(ratingsFile)) return null;

  const save = JSON.parse(readFileSync(saveFile, 'utf8'));
  const doc = save?.doc;
  if (!doc || !Array.isArray(doc.agents)) return null;

  const ledger = new Map();
  let latestTs = 0;
  for (const row of readLines(ratingsFile)) {
    if (row?.source !== 'starnet-city-production') continue;
    latestTs = Math.max(latestTs, Number(row?.ts) || 0);
    for (const entry of Array.isArray(row.entries) ? row.entries : []) {
      const id = String(entry?.agentId || '');
      if (!id) continue;
      ledger.set(id, (ledger.get(id) || 0) + Math.max(0, Number(entry.delta) || 0) * 10);
    }
  }

  const changed = [];
  for (const agent of doc.agents) {
    const earned = ledger.get(String(agent?.id || ''));
    if (!earned) continue;
    const stats = agent.stats && typeof agent.stats === 'object' ? agent.stats : (agent.stats = {});
    const before = Math.max(0, Number(stats.xp) || 0);
    if (earned <= before) continue;
    stats.xp = earned;
    stats.level = Math.max(Number(stats.level) || 1, levelForXp(earned));
    stats.lifetimeXp = Math.max(Number(stats.lifetimeXp) || 0, earned);
    changed.push({ id: agent.id, from: before, to: earned, level: stats.level });
  }
  if (!changed.length) return { changed: 0, credited: ledger.size };

  // Le harness ne doit pas rejouer les mêmes lignes : le filigrane porte sur
  // les ratings de la cité, seule source de ce fichier.
  const station = doc.stationStats && typeof doc.stationStats === 'object'
    ? doc.stationStats
    : (doc.stationStats = {});
  if (latestTs) {
    station.ratingSyncAt = Math.max(Number(station.ratingSyncAt) || 0, latestTs);
    station.ratingSyncVersion = 2;
  }

  const temp = `${saveFile}.${process.pid}.sync.tmp`;
  mkdirSync(dirname(saveFile), { recursive: true });
  writeFileSync(temp, JSON.stringify(save), 'utf8');
  renameSync(temp, saveFile);
  return { changed: changed.length, credited: ledger.size, sample: changed.slice(0, 8) };
}

/** Démarre la passe périodique ; `STARNET_XP_SYNC=0` la désactive. */
export function startProductionXpSync({ root = process.cwd(), intervalMs = DEFAULT_INTERVAL_MS } = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return null;
  if (process.env.STARNET_XP_SYNC === '0') return null;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    try {
      const result = syncProductionXp({ root });
      if (result?.changed) {
        console.log(`[xp-sync] ${result.changed} agent(s) crédité(s) depuis le registre de production.`);
      }
    } catch (error) {
      console.warn('[xp-sync] échec :', String(error?.message || error));
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, Math.max(15_000, Number(intervalMs) || DEFAULT_INTERVAL_MS));
  timer.unref?.();
  tick();
  return timer;
}

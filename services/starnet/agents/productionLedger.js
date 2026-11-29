/**
 * Registre de production des étages StarNet.
 *
 * Une faction exécute un rôle (collecte, enrichissement, juridictions,
 * connecteurs) et obtient un résultat mesuré : N fiches écrites, N fiches
 * enrichies, N juridictions lues, une recette apprise. Ce module transforme ce
 * résultat en deux traces durables :
 *
 *   - une ligne dans `.starnet-workspace/runs.jsonl` (le rôle a réellement
 *     tourné, avec son agentId, ses dates et son volume) ;
 *   - une ligne dans `.starnet-workspace/growth-ratings.jsonl` qui porte l'XP
 *     de l'agent de rôle et un point pour l'orchestrateur de l'étage.
 *
 * L'XP n'est jamais estimé : `units` est le volume mesuré par le rôle. Zéro
 * unité ne crédite rien. Le plafond par passage est celui du moteur XP du
 * harness (50 XP), pour qu'un gros import ne fasse pas sauter dix niveaux d'un
 * coup. Le niveau, lui, reste calculé par la courbe du harness
 * (`LEVEL_K = 25`, niveau n = 25·n·(n−1) XP cumulés).
 *
 * Le registre de croissance est la source de vérité du harness : au prochain
 * chargement, sa boucle de rattrapage applique ces lignes aux stats des agents.
 * Le tableau de bord de la cité les lit directement, donc il montre le niveau
 * réel sans attendre un redémarrage de la station.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const XP_PER_DELTA = 10;
const MAX_DELTA = 5;
const LEVEL_K = 25;

function workspaceOf(root, workspace) {
  if (workspace) return resolve(root, workspace);
  const configured = String(process.env.STARNET_WORKSPACE || '').trim();
  return configured ? resolve(root, configured) : join(root, '.starnet-workspace');
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function levelForXp(xp) {
  const value = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * value) / LEVEL_K)) / 2));
}

/**
 * XP d'un passage : 10 XP par tranche de deux unités, plafonné à 50 XP.
 * 1–2 unités → 10 XP, 3–4 → 20, 5–6 → 30, 7–8 → 40, 9+ → 50.
 */
export function xpForUnits(units) {
  const measured = Math.max(0, Math.floor(Number(units) || 0));
  if (!measured) return 0;
  return Math.min(MAX_DELTA, Math.max(1, Math.ceil(measured / 2))) * XP_PER_DELTA;
}

function lastTimestamp(file) {
  if (!existsSync(file)) return 0;
  try {
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      try {
        const row = JSON.parse(lines[index]);
        const stamp = finite(row?.ts);
        if (stamp !== null) return stamp;
      } catch {
        // une ligne torn ne doit pas empêcher d'écrire la suivante
      }
    }
  } catch {
    return 0;
  }
  return 0;
}

function appendJsonl(file, row) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(row)}\n`, 'utf8');
}

/**
 * Enregistre un rôle productif. Retourne le détail crédité (ou null si le
 * volume est nul). Ne lève jamais : une panne du registre ne doit pas arrêter
 * la collecte réelle.
 */
export function recordRoleProduction({
  root = process.cwd(),
  workspace = null,
  country,
  role,
  units,
  startedAt = null,
  endedAt = Date.now(),
  detail = null,
  status = 'ok',
} = {}) {
  const code = String(country || '').trim().toUpperCase().slice(0, 2);
  const roleId = String(role || '').trim();
  const measured = Math.max(0, Math.floor(Number(units) || 0));
  const xp = xpForUnits(measured);
  if (!/^[A-Z]{2}$/.test(code) || !roleId || !xp) return null;
  const cell = `faction-${code.toLowerCase()}`;
  const agentId = `${cell}-role-${roleId}`;
  const age = Math.max(0, Number(endedAt) - Number(startedAt || endedAt));
  const runId = `city-${code}-${roleId}-${Number(endedAt).toString(36)}`;
  const run = {
    agentId,
    runId,
    startedAt: finite(startedAt) ?? endedAt,
    endedAt,
    durationMs: age,
    reason: 'done',
    outcome: status === 'ok' ? 'succeeded' : 'failed',
    turns: 0,
    source: 'starnet-city',
    country: code,
    role: roleId,
    units: measured,
    xp,
    detail: detail == null ? null : String(detail).slice(0, 300),
  };
  const delta = Math.min(MAX_DELTA, Math.max(1, Math.round(xp / XP_PER_DELTA)));
  const entries = [
    { agentId, id: `work:${runId}`, delta, size: measured >= 9 ? 'large' : measured >= 3 ? 'medium' : 'small' },
  ];
  // L'orchestrateur de l'étage gagne un point quand son étage produit : il a
  // maintenu le rôle en activité, sans s'attribuer le volume du rôle.
  if (cell !== agentId) {
    entries.push({
      agentId: cell,
      id: `work:${runId}:${cell}`,
      delta: 1,
      size: 'small',
    });
  }
  const base = workspaceOf(root, workspace);
  try {
    appendJsonl(join(base, 'runs.jsonl'), run);
    const ratingFile = join(base, 'growth-ratings.jsonl');
    const ts = Math.max(Date.now(), lastTimestamp(ratingFile) + 1);
    appendJsonl(ratingFile, {
      epoch: 1,
      runId,
      verdict: 'great',
      entries,
      ts,
      source: 'starnet-city-production',
      country: code,
      role: roleId,
      units: measured,
    });
    return {
      agentId,
      orchestratorId: cell,
      runId,
      units: measured,
      xp,
      delta,
      level: levelForXp(xp),
    };
  } catch {
    return null;
  }
}

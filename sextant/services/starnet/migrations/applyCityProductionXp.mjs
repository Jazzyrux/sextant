#!/usr/bin/env node
/**
 * Applique au save l'XP de production mesuré par la cité.
 *
 * Le registre `growth-ratings.jsonl` est la source de vérité, mais la station
 * lit le niveau dans `agent.save.json`. Sans cette passe, un agent qui a
 * réellement enrichi 5 fiches reste affiché niveau 1. On ne crédite que les
 * lignes écrites par `starnet-city-production` : les notes du harness ne sont
 * pas rejouées ni modifiées.
 *
 *   node services/starnet/migrations/applyCityProductionXp.mjs --dry
 *   node services/starnet/migrations/applyCityProductionXp.mjs --apply
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { levelForXp } from '../agents/productionLedger.js';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE
  ? resolve(process.env.STARNET_WORKSPACE)
  : join(ROOT, '.starnet-workspace');
const SAVE = join(WORKSPACE, 'agent.save.json');
const RATINGS = join(WORKSPACE, 'growth-ratings.jsonl');
const RECEIPT = join(ROOT, '.gev', 'starnet', 'city-production-xp.json');
const APPLY = process.argv.includes('--apply');

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value), 'utf8');
  renameSync(temp, file);
}

function fail(message) {
  console.error(`ERREUR : ${message}`);
  process.exit(1);
}

if (!existsSync(SAVE)) fail('agent.save.json est absent.');
if (!existsSync(RATINGS)) fail('growth-ratings.jsonl est absent.');

const save = readJson(SAVE);
const doc = save?.doc;
if (!doc || !Array.isArray(doc.agents)) fail('agent.save.json ne contient pas doc.agents.');

const ledger = new Map();
let productionLines = 0;
let latestRatingTs = 0;
for (const line of readFileSync(RATINGS, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    continue;
  }
  if (row?.source !== 'starnet-city-production') continue;
  productionLines += 1;
  latestRatingTs = Math.max(latestRatingTs, Number(row?.ts) || 0);
  for (const entry of Array.isArray(row.entries) ? row.entries : []) {
    const id = String(entry?.agentId || '');
    if (!id) continue;
    const delta = Math.max(0, Number(entry?.delta) || 0);
    ledger.set(id, (ledger.get(id) || 0) + delta * 10);
  }
}

const changed = [];
for (const agent of doc.agents) {
  const id = String(agent?.id || '');
  const earned = ledger.get(id) || 0;
  if (!id || !earned) continue;
  const stats = agent.stats && typeof agent.stats === 'object' ? agent.stats : (agent.stats = {});
  const before = {
    xp: Number(stats.xp) || 0,
    level: Number(stats.level) || 1,
    lifetimeXp: Number(stats.lifetimeXp) || 0,
  };
  const xp = Math.max(before.xp, earned);
  const level = Math.max(before.level, levelForXp(xp));
  const lifetimeXp = Math.max(before.lifetimeXp, xp);
  if (xp === before.xp && level === before.level && lifetimeXp === before.lifetimeXp) continue;
  stats.xp = xp;
  stats.level = level;
  stats.lifetimeXp = lifetimeXp;
  changed.push({ id, name: agent.name || id, before, after: { xp, level, lifetimeXp } });
}

  changed.sort((left, right) => right.after.level - left.after.level || right.after.xp - left.after.xp);
if (changed.length && latestRatingTs) {
  // Le harness ne doit pas rejouer ces mêmes lignes au prochain chargement :
  // le filigrane dit qu'elles sont déjà dans les stats.
  const station = doc.stationStats && typeof doc.stationStats === 'object'
    ? doc.stationStats
    : (doc.stationStats = {});
  station.ratingSyncAt = Math.max(Number(station.ratingSyncAt) || 0, latestRatingTs);
  station.ratingSyncVersion = 2;
}
const summary = {
  apply: APPLY,
  productionLines,
  latestRatingTs,
  creditedAgents: ledger.size,
  changed: changed.length,
  leveled: changed.filter((row) => row.after.level > row.before.level).length,
  maxLevel: changed.length ? changed[0].after.level : null,
  top: changed.slice(0, 20),
};

if (!APPLY) {
  console.log(JSON.stringify(summary, null, 1));
  console.log('DRY — rien écrit. Ajoute --apply pour modifier agent.save.json.');
  process.exit(0);
}

if (!changed.length) {
  console.log(JSON.stringify(summary, null, 1));
  console.log('Aucun changement : le save est déjà à jour.');
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = join(WORKSPACE, 'migration-backups', `city-xp-${stamp}`);
mkdirSync(backup, { recursive: true });
copyFileSync(SAVE, join(backup, 'agent.save.json'));
writeJson(SAVE, save);
writeJson(RECEIPT, { ...summary, at: new Date().toISOString(), backup, saveBytes: statSync(SAVE).size });
console.log(JSON.stringify(summary, null, 1));
console.log(`écrit : ${SAVE}`);
console.log(`sauvegarde : ${backup}`);
console.log(`reçu : ${RECEIPT}`);

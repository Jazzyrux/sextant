/**
 * Risk register for tracking project risks with owner, indicator, and mitigation plan.
 *
 * Each risk is identified by a unique key and contains:
 * - owner: responsible person or team
 * - indicator: measurable signal that the risk is materialising
 * - plan: mitigation or contingency actions
 * - status: current state (open, monitoring, mitigated, closed)
 * - probability: likelihood (low, medium, high)
 * - impact: severity (low, medium, high, critical)
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const RISK_STATUSES = Object.freeze([
  'open',
  'monitoring',
  'mitigated',
  'closed',
]);

const PROBABILITY_LEVELS = Object.freeze(['low', 'medium', 'high']);
const IMPACT_LEVELS = Object.freeze(['low', 'medium', 'high', 'critical']);

const REGISTER_DIR = '.gev/risks';
const REGISTER_FILE = 'register.json';

function registerPath() {
  return resolve(process.env.GEV_RISK_DIR || REGISTER_DIR, REGISTER_FILE);
}

function ensureDir(path) {
  const dir = dirname(path);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function loadRegister() {
  const path = registerPath();
  if (!existsSync(path)) {
    return Object.create(null);
  }
  try {
    const raw = readFileSync(path, 'utf8');
    return JSON.parse(raw);
  } catch {
    return Object.create(null);
  }
}

function saveRegister(register) {
  const path = registerPath();
  ensureDir(path);
  writeFileSync(path, JSON.stringify(register, null, 2), 'utf8');
}

function validateRisk(risk) {
  if (!risk || typeof risk !== 'object') {
    throw new Error('Risk must be an object');
  }
  if (!risk.key || typeof risk.key !== 'string') {
    throw new Error('Risk must have a string key');
  }
  if (!risk.owner || typeof risk.owner !== 'string') {
    throw new Error('Risk must have an owner');
  }
  if (!risk.indicator || typeof risk.indicator !== 'string') {
    throw new Error('Risk must have an indicator');
  }
  if (!risk.plan || typeof risk.plan !== 'string') {
    throw new Error('Risk must have a plan');
  }
  if (risk.status && !RISK_STATUSES.includes(risk.status)) {
    throw new Error(`Invalid status: ${risk.status}. Must be one of ${RISK_STATUSES.join(', ')}`);
  }
  if (risk.probability && !PROBABILITY_LEVELS.includes(risk.probability)) {
    throw new Error(`Invalid probability: ${risk.probability}. Must be one of ${PROBABILITY_LEVELS.join(', ')}`);
  }
  if (risk.impact && !IMPACT_LEVELS.includes(risk.impact)) {
    throw new Error(`Invalid impact: ${risk.impact}. Must be one of ${IMPACT_LEVELS.join(', ')}`);
  }
}

export function createRisk(key, { owner, indicator, plan, status = 'open', probability = 'medium', impact = 'medium', metadata = {} }) {
  const risk = {
    key,
    owner,
    indicator,
    plan,
    status,
    probability,
    impact,
    metadata,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  validateRisk(risk);
  return risk;
}

export function addRisk(risk) {
  const register = loadRegister();
  if (register[risk.key]) {
    throw new Error(`Risk with key "${risk.key}" already exists`);
  }
  validateRisk(risk);
  const now = new Date().toISOString();
  register[risk.key] = { ...risk, createdAt: risk.createdAt || now, updatedAt: now };
  saveRegister(register);
  return register[risk.key];
}

export function getRisk(key) {
  const register = loadRegister();
  return register[key] || null;
}

export function listRisks(filter = {}) {
  const register = loadRegister();
  return Object.values(register).filter(risk => {
    if (filter.status && risk.status !== filter.status) return false;
    if (filter.owner && risk.owner !== filter.owner) return false;
    if (filter.probability && risk.probability !== filter.probability) return false;
    if (filter.impact && risk.impact !== filter.impact) return false;
    return true;
  });
}

export function updateRisk(key, updates) {
  const register = loadRegister();
  if (!register[key]) {
    throw new Error(`Risk with key "${key}" not found`);
  }
  const updated = { ...register[key], ...updates, key, updatedAt: new Date().toISOString() };
  validateRisk(updated);
  register[key] = updated;
  saveRegister(register);
  return updated;
}

export function deleteRisk(key) {
  const register = loadRegister();
  if (!register[key]) {
    return false;
  }
  delete register[key];
  saveRegister(register);
  return true;
}

export function clearRegister() {
  saveRegister(Object.create(null));
}

export const RISK_STATUSES_LIST = RISK_STATUSES;
export const PROBABILITY_LEVELS_LIST = PROBABILITY_LEVELS;
export const IMPACT_LEVELS_LIST = IMPACT_LEVELS;

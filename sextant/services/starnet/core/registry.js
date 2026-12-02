/**
 * StarNet's registry: every faction, every army unit and every agent module.
 *
 * The summary endpoints answer "how many"; these answer "which ones". They
 * read the same persisted state as the offices, never a second copy, and they
 * omit the large candidate payloads so the screen can list the whole roster.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const STARNET_REGISTRY_VERSION = 1;

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value, max = 180) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

function iso(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(number)) return null;
  const date = new Date(number < 1e12 ? number * 1000 : number);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function count(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  return typeof value === 'object' ? Object.keys(value).length : 0;
}

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function roleRow(id, role) {
  return {
    id,
    status: text(role?.status, 24) || 'unknown',
    attempts: finite(role?.attempts),
    failures: finite(role?.failures),
    busy: role?.busy === true,
    lastRunAt: iso(role?.lastRunAt),
    lastResult: text(role?.lastResult, 180),
    lastError: text(role?.lastError, 180),
  };
}

function factionRow(faction) {
  const roles = Object.entries(faction?.roles || {})
    .map(([id, role]) => roleRow(id, role))
    .sort((a, b) => a.id.localeCompare(b.id, 'fr'));
  return {
    country: text(faction?.country, 8) || '—',
    name: text(faction?.name, 80) || '—',
    cycle: finite(faction?.cycle),
    revivals: finite(faction?.revivals),
    lastRunAt: iso(faction?.lastRunAt),
    mission: faction?.mission
      ? {
          role: text(faction.mission.role, 40),
          label: text(faction.mission.label, 60),
          text: text(faction.mission.text, 180),
          at: iso(faction.mission.at),
        }
      : null,
    roles,
    roleCount: roles.length,
    working: roles.filter((role) => role.status === 'ok').length,
    blocked: roles.filter(
      (role) => role.status === 'blocked' || role.status === 'error' || role.lastError,
    ).length,
    jarvis: faction?.jarvis
      ? {
          helpers: count(faction.jarvis.helpers),
          decisions: count(faction.jarvis.decisions),
        }
      : null,
  };
}

/**
 * All factions, optionally filtered by a country name or code. No limit by
 * default: the user asked to see the whole roster, not a sample.
 */
export function factionRoster({
  root = process.cwd(),
  query = '',
  limit = null,
} = {}) {
  const state = readJson(join(root, '.gev', 'agents', 'factions.json'));
  const all = Object.values(state?.factions || {})
    .map(factionRow)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const needle = normalize(query);
  const filtered = needle
    ? all.filter((row) => normalize(`${row.name} ${row.country}`).includes(needle))
    : all;
  const max = Number(limit);
  const shown = Number.isFinite(max) && max > 0 ? filtered.slice(0, max) : filtered;
  return {
    version: STARNET_REGISTRY_VERSION,
    available: Boolean(state),
    total: all.length,
    matching: filtered.length,
    shown: shown.length,
    source: '.gev/agents/factions.json',
    asOf: iso(state?.lastRunAt || state?.updatedAt),
    items: shown,
  };
}

function countryUnit(unit) {
  return {
    country: text(unit?.country, 8) || '—',
    name: text(unit?.name, 80) || '—',
    sector: text(unit?.sector, 40),
    lastRunAt: iso(unit?.lastRunAt),
    seeded: finite(unit?.seeded),
    censusRuns: finite(unit?.censusRuns),
    quantitativeRuns: finite(unit?.quantitativeRuns),
    qualitativeRuns: finite(unit?.qualitativeRuns),
    sourceRuns: finite(unit?.sourceRuns),
    tasksSeeded: finite(unit?.tasksSeeded),
    lastHarvest: text(unit?.lastHarvest, 40),
    lastEnrich: text(unit?.lastEnrich, 40),
  };
}

function integrationTeam(team) {
  return {
    country: text(team?.country, 12) || '—',
    name: text(team?.name, 80) || '—',
    scope: text(team?.scope, 40),
    focus: text(team?.focus, 60),
    status: text(team?.status, 30) || 'unknown',
    runs: finite(team?.runs),
    lastRunAt: iso(team?.lastRunAt),
    lastError: text(team?.lastError, 180),
    assigned: finite(team?.assigned),
    reviewed: finite(team?.reviewed),
    roles: Array.isArray(team?.roles) ? team.roles.map((role) => text(role, 40)).filter(Boolean) : [],
  };
}

export function armyRoster({ root = process.cwd() } = {}) {
  const countryState = readJson(join(root, '.gev', 'agents', 'country-army.json'));
  const integrationState = readJson(
    join(root, '.gev', 'agents', 'integration-army.json'),
  );
  const units = Object.values(countryState?.units || {})
    .map(countryUnit)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const teams = Object.values(integrationState?.teams || {})
    .map(integrationTeam)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return {
    version: STARNET_REGISTRY_VERSION,
    available: Boolean(countryState || integrationState),
    asOf: iso(integrationState?.lastRunAt || countryState?.lastRunAt),
    country: {
      available: Boolean(countryState),
      total: units.length,
      runs: finite(countryState?.runs),
      lastRunAt: iso(countryState?.lastRunAt),
      source: '.gev/agents/country-army.json',
      units,
    },
    integration: {
      available: Boolean(integrationState),
      total: teams.length,
      runs: finite(integrationState?.runs),
      lastRunAt: iso(integrationState?.lastRunAt),
      assigned: finite(integrationState?.assigned),
      skipped: finite(integrationState?.skipped),
      sources: count(integrationState?.sources),
      source: '.gev/agents/integration-army.json',
      teams,
    },
  };
}

const SKIP_DIRS = new Set(['node_modules', 'static', 'models']);

function walk(dir, base, rows) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, base, rows);
      continue;
    }
    if (!/\.(m?js)$/.test(entry.name)) continue;
    const stat = statSync(full);
    const relative = full.slice(base.length + 1).replaceAll('\\', '/');
    rows.push({
      name: entry.name,
      path: relative,
      area: relative.split('/')[0] || 'root',
      test: entry.name.includes('.test.'),
      bytes: stat.size,
      updatedAt: stat.mtime.toISOString(),
    });
  }
}

/** The code inventory: 100+ modules, their area, size and last write. */
export function systemInventory({ root = process.cwd() } = {}) {
  const base = join(root, 'services', 'starnet');
  const rows = [];
  if (existsSync(base)) walk(base, base, rows);
  const modules = rows.filter((row) => !row.test);
  const tests = rows.filter((row) => row.test);
  const areas = new Map();
  for (const row of modules) {
    const current = areas.get(row.area) || { area: row.area, modules: 0, bytes: 0 };
    current.modules += 1;
    current.bytes += row.bytes;
    areas.set(row.area, current);
  }
  const modelsDir = join(base, 'agents', 'models');
  const models = existsSync(modelsDir)
    ? readdirSync(modelsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => {
          const stat = statSync(join(modelsDir, entry.name));
          return {
            name: entry.name,
            bytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    : [];
  return {
    version: STARNET_REGISTRY_VERSION,
    available: modules.length > 0,
    root: 'services/starnet',
    modules: modules.length,
    tests: tests.length,
    bytes: modules.reduce((sum, row) => sum + row.bytes, 0),
    areas: [...areas.values()].sort((a, b) => a.area.localeCompare(b.area, 'fr')),
    models,
    items: modules.sort((a, b) => a.path.localeCompare(b.path, 'fr')),
    testItems: tests.sort((a, b) => a.path.localeCompare(b.path, 'fr')),
  };
}

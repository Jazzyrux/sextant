import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { SECTOR_IDS, SECTOR_VOCABULARY } from './sectors.js';
import { WORLD_REGISTERS } from './worldRegisters.js';
import { readMacroWorldSnapshot } from './macroWorld.js';
import { countryRollup } from './countryRollup.js';

/**
 * The country army: one infantry unit per country, orchestrated by one HQ.
 *
 * It does not replace the harvester, the enricher or the source scouts; it
 * makes them work country by country instead of in one anonymous global queue.
 *
 * Each unit has four explicit roles:
 *   census       — seed an OSM/registry task at the official capital;
 *   quantitative — let the enricher claim pending rows with numeric fields;
 *   qualitative  — let the same enricher read descriptions, products, services;
 *   sources      — use the register scout/directory already attached to the
 *                  country, and report when no machine access exists.
 *
 * The HQ chooses the oldest units, seeds bounded tasks, runs one country-scoped
 * harvest/enrichment pass, records the result and writes its state. It never
 * invents a company or a country coordinate: a unit without a capital position
 * is still listed, but receives no OSM task.
 */

export const COUNTRY_ARMY_VERSION = 1;
export const COUNTRY_ARMY_INTERVAL_MS = 5 * 60_000;
export const COUNTRY_ARMY_UNIT_COOLDOWN_MS = 3 * 60 * 60_000;
// Five countries at a time, not the whole roster: the acquisition army advances
// in batches, and a manual run of one country is not throttled by this count.
export const COUNTRY_ARMY_UNITS_PER_CYCLE = 5;

const ADAPTERS = Object.freeze({
  FR: 'annuaire',
  NO: 'brreg',
  FI: 'prh',
  CZ: 'ares',
  BR: 'brasilapi',
  US: 'sec',
  GB: 'companieshouse',
});

const ACCESS_PRIORITY = Object.freeze({
  'open-bulk': 30,
  'open-api': 24,
  search: 8,
  paid: 2,
  fragmented: 1,
});

export function countryArmyPath() {
  const configured = process.env.GEV_COUNTRY_ARMY_STATE;
  if (configured && configured.trim())
    return resolve(process.cwd(), configured.trim());
  return resolve(process.cwd(), '.gev', 'agents', 'country-army.json');
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value)}\n`);
  renameSync(temporary, path);
}

function countryCode(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .slice(0, 2);
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * Build the roster from the macro-world snapshot when available (217 World
 * Bank economies), merged with the business-register directory. The six
 * territories without an official capital coordinate stay in the army but do
 * not receive an OSM task.
 */
export function buildCountryUnits({
  snapshot = readMacroWorldSnapshot(),
  registers = WORLD_REGISTERS,
} = {}) {
  const units = new Map();
  for (const country of snapshot?.countries || []) {
    const code = countryCode(country.iso2);
    if (!code) continue;
    units.set(code, {
      country: code,
      iso3: country.iso3 || null,
      name: country.name || code,
      capital: country.capital || null,
      lat: finite(country.lat),
      lon: finite(country.lon),
      positionBasis: country.positionBasis || 'capital',
      register: null,
      registerAccess: null,
      adapter: ADAPTERS[code] || null,
      source: 'world-bank',
    });
  }
  for (const register of registers || []) {
    const code = countryCode(register.country);
    if (!code) continue;
    const current = units.get(code) || {
      country: code,
      iso3: null,
      name: register.name || code,
      capital: null,
      lat: finite(register.lat),
      lon: finite(register.lon),
      positionBasis: 'register-directory',
      register: null,
      registerAccess: null,
      adapter: ADAPTERS[code] || null,
      source: 'world-registers',
    };
    units.set(code, {
      ...current,
      name: current.name || register.name || code,
      lat: current.lat ?? finite(register.lat),
      lon: current.lon ?? finite(register.lon),
      register: register.register || current.register,
      registerAccess: register.access || current.registerAccess,
      adapter: current.adapter || ADAPTERS[code] || null,
    });
  }
  return [...units.values()]
    .map((unit) => ({
      ...unit,
      roles: {
        // Only an official capital position may seed a spatial census. A
        // register-directory centroid is not promoted to a country point.
        census:
          unit.positionBasis === 'capital' &&
          Number.isFinite(unit.lat) &&
          Number.isFinite(unit.lon),
        quantitative: true,
        qualitative: true,
        sources: Boolean(unit.register || unit.adapter),
      },
      priority:
        (unit.adapter ? 60 : 0) +
        (ACCESS_PRIORITY[unit.registerAccess] || 0) +
        (Number.isFinite(unit.lat) && Number.isFinite(unit.lon) ? 12 : 0),
    }))
    .sort(
      (left, right) =>
        right.priority - left.priority || left.country.localeCompare(right.country),
    );
}

function sectorTerm(sector) {
  return SECTOR_VOCABULARY[sector]?.terms?.[0] || sector;
}

function englishSectorTerm(sector) {
  const terms = SECTOR_VOCABULARY[sector]?.terms || [];
  return terms.find((term) => /^[\x00-\x7F]+$/.test(term)) || terms[0] || sector;
}

/** Build a bounded set of tasks for one country unit and one sector. */
export function buildCountryTasks(
  unit,
  { sector = 'services', at = Date.now() } = {},
) {
  if (!unit?.country || !SECTOR_IDS.includes(sector)) return [];
  const tasks = [];
  const term = sectorTerm(sector);
  const englishTerm = englishSectorTerm(sector);
  const basePriority = Math.max(1, Math.min(50, unit.priority || 1));
  // Try the most specific machine-readable source first. OSM is seeded too,
  // but its public endpoint is slow or unavailable from some hosts; a country
  // must not wait behind that timeout when its register or GLEIF can answer.
  if (unit.adapter) {
    tasks.push({
      id: `army:${unit.adapter}:${unit.country}:${sector}`,
      source: unit.adapter,
      label: `Armée ${unit.country} · ${sector} · ${unit.adapter}`,
      params: {
        query: term,
        sector,
        country: unit.country,
        army: true,
      },
      nextRunAt: at,
      priority: Math.min(50, basePriority + 2),
    });
  }
  // GLEIF accepts a legal-address country filter. It gives legal entities to
  // countries that have no national adapter on this machine.
  tasks.push({
    id: `army:gleif:${unit.country}:${sector}`,
    source: 'gleif',
    label: `Armée ${unit.country} · ${sector} · GLEIF`,
    params: {
      query: englishTerm,
      sector,
      country: unit.country,
      army: true,
    },
    nextRunAt: at,
    priority: Math.min(50, basePriority + 1),
  });
  if (unit.roles?.census && Number.isFinite(unit.lat) && Number.isFinite(unit.lon)) {
    tasks.push({
      id: `army:osm:${unit.country}:${sector}`,
      source: 'osm',
      label: `Armée ${unit.country} · ${sector} · OSM`,
      params: {
        lat: unit.lat,
        lon: unit.lon,
        radiusKm: 20,
        sector,
        city: unit.capital || unit.name,
        country: unit.country,
        army: true,
      },
      nextRunAt: at,
      priority: basePriority,
    });
  }
  return tasks;
}

/**
 * Pick the units that have waited longest. A full sweep is spread over many
 * cycles; no single pass tries to visit 217 countries at once.
 */
export function selectArmyUnits(
  units,
  state = {},
  {
    limit = COUNTRY_ARMY_UNITS_PER_CYCLE,
    now = Date.now(),
    cooldownMs = COUNTRY_ARMY_UNIT_COOLDOWN_MS,
  } = {},
) {
  const count = Math.max(1, Math.min(Number(limit) || 6, 20));
  const records = state?.units || {};
  return units
    .map((unit) => ({
      ...unit,
      lastRunAt: records[unit.country]?.lastRunAt || 0,
    }))
    .sort((left, right) => {
      const leftDue = left.lastRunAt + cooldownMs <= now ? 0 : 1;
      const rightDue = right.lastRunAt + cooldownMs <= now ? 0 : 1;
      return (
        leftDue - rightDue ||
        left.lastRunAt - right.lastRunAt ||
        right.priority - left.priority ||
        left.country.localeCompare(right.country)
      );
    })
    .slice(0, count);
}

function emptyState() {
  return {
    version: COUNTRY_ARMY_VERSION,
    runs: 0,
    lastRunAt: null,
    sectorCursor: 0,
    units: {},
    lastUnits: [],
    errors: [],
  };
}

export function readCountryArmyState(file = countryArmyPath()) {
  const state = readJson(file);
  if (!state || state.version !== COUNTRY_ARMY_VERSION) return emptyState();
  return {
    ...emptyState(),
    ...state,
    units: state.units && typeof state.units === 'object' ? state.units : {},
    errors: Array.isArray(state.errors) ? state.errors : [],
  };
}

function statsForCountries(store, countries) {
  if (!store?.query || !countries.length) return new Map();
  try {
    // One persisted `GROUP BY country` serves every country at once. Asking
    // per country scanned each register's millions of rows on every poll.
    const wanted = new Set(countries.map((country) => countryCode(country)));
    const stats = new Map();
    for (const row of countryRollup(store)) {
      const code = countryCode(row.country);
      if (!wanted.has(code)) continue;
      stats.set(code, {
        book: Number(row.book) || 0,
        quantitative: Number(row.quantitative) || 0,
        qualitative: Number(row.qualitative) || 0,
        pending: Number(row.pending) || 0,
        enriched: Number(row.enriched) || 0,
      });
    }
    return stats;
  } catch {
    return new Map();
  }
}

let activeCycle = null;

/**
 * One HQ pass. A second caller (the automatic timer or the owner's button)
 * receives a skipped result instead of racing the same units and the same
 * state file. The actual pass lives in executeCountryArmyCycle below.
 */
export async function runCountryArmyCycle(options = {}) {
  if (activeCycle)
    return {
      skipped: true,
      reason: 'cycle-running',
      state: readCountryArmyState(options.stateFile || countryArmyPath()),
      results: [],
      selected: 0,
      errors: [],
    };
  const cycle = executeCountryArmyCycle(options);
  activeCycle = cycle;
  try {
    return await cycle;
  } finally {
    if (activeCycle === cycle) activeCycle = null;
  }
}

async function executeCountryArmyCycle({
  agents,
  units,
  stateFile = countryArmyPath(),
  limit = COUNTRY_ARMY_UNITS_PER_CYCLE,
  cooldownMs = COUNTRY_ARMY_UNIT_COOLDOWN_MS,
  country = null,
  now = Date.now(),
  persist = true,
  sourceProbe = null,
} = {}) {
  if (!agents?.runHarvestCycle || !agents?.runEnrichCycle)
    throw new TypeError('The country army needs the business agents');
  const requested = String(country || '').trim().toUpperCase();
  const roster = (units || buildCountryUnits()).filter(
    (unit) => !requested || unit.country === requested,
  );
  const state = readCountryArmyState(stateFile);
  const selected = selectArmyUnits(roster, state, {
    limit,
    now,
    cooldownMs,
  });
  const errors = [];
  const results = [];
  for (let index = 0; index < selected.length; index += 1) {
    const unit = selected[index];
    const sector =
      SECTOR_IDS[(state.sectorCursor + index) % SECTOR_IDS.length] ||
      'services';
    const tasks = buildCountryTasks(unit, { sector, at: now });
    let seeded = 0;
    try {
      seeded = unit.country
        ? agents.store?.seedTasks?.(tasks) || 0
        : 0;
    } catch (error) {
      errors.push({
        country: unit.country,
        stage: 'seed',
        error: String(error?.message || error).slice(0, 200),
      });
    }
    let sources = null;
    try {
      if (typeof sourceProbe === 'function')
        sources = await sourceProbe(unit.country);
    } catch (error) {
      errors.push({
        country: unit.country,
        stage: 'sources',
        error: String(error?.message || error).slice(0, 200),
      });
    }
    let harvest = null;
    let enrich = null;
    try {
      harvest = await agents.runHarvestCycle({
        limit: 2,
        country: unit.country,
      });
    } catch (error) {
      errors.push({
        country: unit.country,
        stage: 'harvest',
        error: String(error?.message || error).slice(0, 200),
      });
    }
    if (Array.isArray(harvest?.errors) && harvest.errors.length)
      errors.push({
        country: unit.country,
        stage: 'harvest',
        error: String(harvest.errors[0]).slice(0, 200),
      });
    try {
      enrich = await agents.runEnrichCycle({
        limit: 1,
        country: unit.country,
      });
    } catch (error) {
      errors.push({
        country: unit.country,
        stage: 'enrich',
        error: String(error?.message || error).slice(0, 200),
      });
    }
    const previous = state.units[unit.country] || {};
    state.units[unit.country] = {
      ...previous,
      country: unit.country,
      name: unit.name,
      sector,
      lastRunAt: now,
      lastSector: sector,
      seeded: (previous.seeded || 0) + seeded,
      censusRuns: (previous.censusRuns || 0) + (harvest ? 1 : 0),
      quantitativeRuns:
        (previous.quantitativeRuns || 0) + (enrich ? 1 : 0),
      qualitativeRuns: (previous.qualitativeRuns || 0) + (enrich ? 1 : 0),
      sourceRuns: (previous.sourceRuns || 0) + (sources ? 1 : 0),
      tasksSeeded: seeded,
      lastHarvest: harvest?.skipped
        ? 'skipped'
        : harvest?.errors?.length
          ? 'partial'
          : harvest
            ? 'ran'
            : 'error',
      lastEnrich: enrich?.skipped ? 'skipped' : enrich ? 'ran' : 'error',
    };
    results.push({
      country: unit.country,
      name: unit.name,
      sector,
      seeded,
      sources,
      harvest,
      enrich,
    });
  }

  const countries = selected.map((unit) => unit.country);
  const stats = statsForCountries(agents.store, countries);
  for (const [country, row] of stats) {
    state.units[country] = {
      ...(state.units[country] || { country }),
      ...row,
    };
  }
  state.runs += 1;
  state.lastRunAt = new Date(now).toISOString();
  state.sectorCursor = (state.sectorCursor + selected.length) % SECTOR_IDS.length;
  state.lastUnits = results.map((result) => result.country);
  state.errors = [...state.errors, ...errors].slice(-20);
  if (persist) writeJson(stateFile, state);
  return { state, results, selected: selected.length, errors };
}

const unitsWithStats = (units, state) =>
  units.map((unit) => ({
    ...unit,
    ...(state?.units?.[unit.country] || {}),
    roles: unit.roles,
  }));

let timer = null;
let interval = null;
let startedAt = null;
let runInFlight = null;
let intervalMs = COUNTRY_ARMY_INTERVAL_MS;
let sourceProbe = null;

export function countryArmyStatus({
  state = readCountryArmyState(),
  units = buildCountryUnits(),
  store = null,
  running = Boolean(timer || interval),
} = {}) {
  const enriched = unitsWithStats(units, state);
  const stats = statsForCountries(store, units.map((unit) => unit.country));
  const withStats = enriched.map((unit) => ({
    ...unit,
    ...(stats.get(unit.country) || {}),
  }));
  const visited = withStats.filter((unit) => unit.lastRunAt).length;
  const withBook = withStats.filter((unit) => (unit.book || 0) > 0).length;
  const withQuantitative = withStats.filter(
    (unit) => (unit.quantitative || 0) > 0,
  ).length;
  const withQualitative = withStats.filter(
    (unit) => (unit.qualitative || 0) > 0,
  ).length;
  return {
    version: COUNTRY_ARMY_VERSION,
    running,
    startedAt,
    intervalMs,
    nextRunAt:
      state.lastRunAt && intervalMs
        ? new Date(Date.parse(state.lastRunAt) + intervalMs).toISOString()
        : null,
    runs: state.runs || 0,
    lastRunAt: state.lastRunAt || null,
    units: withStats.length,
    visited,
    due: withStats.filter(
      (unit) =>
        !unit.lastRunAt ||
        unit.lastRunAt + COUNTRY_ARMY_UNIT_COOLDOWN_MS <= Date.now(),
    ).length,
    withBook,
    withQuantitative,
    withQualitative,
    withCensusRole: withStats.filter((unit) => unit.roles?.census).length,
    withSourceRole: withStats.filter((unit) => unit.roles?.sources).length,
    // The full roster, not only the biggest books: one record per infantry
    // unit, including countries that have no machine-readable register yet.
    countries: withStats.map((unit) => ({
      country: unit.country,
      name: unit.name,
      capital: unit.capital || null,
      lat: unit.lat,
      lon: unit.lon,
      priority: unit.priority,
      roles: unit.roles,
      book: unit.book || 0,
      quantitative: unit.quantitative || 0,
      qualitative: unit.qualitative || 0,
      pending: unit.pending || 0,
      enriched: unit.enriched || 0,
      lastRunAt: unit.lastRunAt || null,
      lastSector: unit.lastSector || null,
      lastHarvest: unit.lastHarvest || null,
      lastEnrich: unit.lastEnrich || null,
      sourceRuns: unit.sourceRuns || 0,
    })),
    topUnits: withStats
      .slice()
      .sort(
        (left, right) =>
          (right.book || 0) - (left.book || 0) ||
          right.priority - left.priority ||
          left.country.localeCompare(right.country),
      )
      .slice(0, 24)
      .map((unit) => ({
        country: unit.country,
        name: unit.name,
        book: unit.book || 0,
        quantitative: unit.quantitative || 0,
        qualitative: unit.qualitative || 0,
        pending: unit.pending || 0,
        lastRunAt: unit.lastRunAt || null,
      })),
    errors: (state.errors || []).slice(-8),
    note: 'Une unité par pays ; recensement, quantitatif, qualitatif et sources restent tracés séparément.',
  };
}

/**
 * Start the 24/7 headquarters. The first pass is delayed so the server and the
 * macro roster can settle; subsequent passes are unref'd and bounded.
 */
export function startCountryArmy({
  agents,
  intervalMs: requestedInterval = Number(process.env.GEV_COUNTRY_ARMY_INTERVAL_MS) ||
    COUNTRY_ARMY_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_COUNTRY_ARMY_DELAY_MS) || 12_000,
  sourceProbe: requestedSourceProbe = null,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return countryArmyStatus({ store: agents?.store, running: false });
  if (process.env.GEV_COUNTRY_ARMY === '0' || !agents)
    return countryArmyStatus({ store: agents?.store, running: false });
  if (timer || interval)
    return countryArmyStatus({
      store: agents.store,
      running: true,
    });
  intervalMs = Math.max(60_000, Number(requestedInterval) || COUNTRY_ARMY_INTERVAL_MS);
  sourceProbe = requestedSourceProbe;
  startedAt = new Date().toISOString();
  const run = () => {
    if (runInFlight) return;
    runInFlight = runCountryArmyCycle({ agents, sourceProbe })
      .catch(() => {})
      .finally(() => {
        runInFlight = null;
      });
  };
  timer = setTimeout(() => {
    timer = null;
    run();
    interval = setInterval(run, intervalMs);
    interval.unref?.();
  }, Math.max(0, initialDelayMs));
  timer.unref?.();
  return countryArmyStatus({ store: agents.store, running: true });
}

export function stopCountryArmy({ store = null } = {}) {
  if (timer) clearTimeout(timer);
  if (interval) clearInterval(interval);
  timer = null;
  interval = null;
  startedAt = null;
  runInFlight = null;
  sourceProbe = null;
  return countryArmyStatus({ store, running: false });
}

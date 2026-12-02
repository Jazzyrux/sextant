/**
 * Country acquisition army.
 *
 * One logical unit per country, not one global queue. Each unit has two
 * independent jobs:
 *
 *   - census: import the national register when a complete product exists;
 *     otherwise (or when the national file is too large) descend the
 *     administrative ladder and let the unit collect what it can per state,
 *     region, department, city and neighbourhood;
 *   - macro: use the World Bank national values when they exist, then search
 *     the country's portals for subnational macro datasets when the national
 *     layer is partial.
 *
 * The agents do the work. The CLI and the assistant are only observers. Every
 * unit keeps its own cursor, retry time and explicit blocker so a failure in
 * one country never stops the other 217.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DIVISION_LEVELS,
  discoverDivisions,
  fetchOsmBusinesses,
  importOsmBusinesses,
} from './administrativeDivisions.js';
import {
  buildCensusPlan,
  readCensusCorpsState,
  recordCensusImport,
} from './censusCorps.js';
import {
  CensusSkip,
  coverageForProduct,
  importBulkProduct,
} from './censusImporters.js';
import {
  loadMacroWorldPortals,
  parseMacroResults,
  readMacroWorldSnapshot,
  startMacroWorldAgent,
  WORLD_INDICATORS,
} from './macroWorld.js';

export const ACQUISITION_ARMY_VERSION = 1;
export const RELAUNCH_COOLDOWN_MS = 5 * 60_000;
export const RELAUNCH_PER_HOUR = 3;
export const ACQUISITION_ARMY_INTERVAL_MS = 15 * 60_000;
export const ACQUISITION_ARMY_DELAY_MS = 45_000;
// Five countries per automatic batch, like apps restored in groups: the
// owner's manual run of one country is not throttled by this count.
export const ACQUISITION_COUNTRIES_PER_CYCLE = 5;
export const ACQUISITION_CONCURRENCY = 2;

// No local ceiling by default. A national register is imported whole even when
// it is large; the administrative ladder is a way to find a register that is
// only published below the national level, never a way to make an import
// "digestible". An operator can still set an explicit ceiling for a constrained
// machine, but it then blocks the national path instead of silently replacing
// it with subdivisions.
const DEFAULT_MAX_BYTES = Number(process.env.GEV_ACQUISITION_MAX_BYTES) || 0;
const DEFAULT_MAX_RECORDS =
  Number(process.env.GEV_ACQUISITION_MAX_RECORDS) || 0;
const NO_NATIONAL_FILE_CODES = new Set([
  'manual',
  'index',
  'no-url',
  'unknown-product',
  'needs-adapter',
  'unsupported',
]);
const RETRY_MS = 6 * 3_600_000;
const EXHAUSTED_MS = 7 * 86_400_000;

const CENSUS_PRODUCT_PRIORITY = Object.freeze([
  'national',
  'active-national',
  'federal',
  'subnational',
  'partial',
]);

function armyPath(file) {
  return resolve(
    file ||
      process.env.GEV_ACQUISITION_STATE ||
      '.gev/agents/country-acquisition.json',
  );
}

function censusDbPath(file) {
  return resolve(file || process.env.GEV_CENSUS_DB || '.gev/census.sqlite');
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
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

/**
 * A failed download says "fetch failed" and puts everything useful in
 * `error.cause`. Throwing that away is what made a blocked country look like a
 * mystery for twelve attempts: the reason is now written with its cause.
 */
function errorText(error) {
  const cause = error?.cause?.code || error?.cause?.message || null;
  const message = String(error?.message || error);
  const text = cause && !message.includes(cause) ? `${message} (${cause})` : message;
  return text.slice(0, 400);
}

function emptyState() {
  return {
    version: ACQUISITION_ARMY_VERSION,
    runs: 0,
    lastRunAt: null,
    countries: {},
    log: [],
  };
}

export function readAcquisitionState(file) {
  const parsed = readJson(armyPath(file));
  if (!parsed || typeof parsed !== 'object') return emptyState();
  return {
    ...emptyState(),
    ...parsed,
    countries:
      parsed.countries && typeof parsed.countries === 'object'
        ? parsed.countries
        : {},
    log: Array.isArray(parsed.log) ? parsed.log : [],
  };
}

/**
 * Put one country back in the army's own queue after a failure.
 *
 * The acquisition army parks a blocked country for six hours so a hostile host
 * is not hammered. That backoff is correct for the host and wrong for a
 * transient error: the faction's Ultron asks here to take the country back now.
 * The refusal is part of the contract — too recent, budget spent, nothing to
 * relaunch — and is returned so the panel says why nothing moved.
 */
export function requeueCountry(
  code,
  {
    stateFile,
    now = Date.now(),
    cooldownMs = RELAUNCH_COOLDOWN_MS,
    maxPerHour = RELAUNCH_PER_HOUR,
  } = {},
) {
  const country = String(code || '')
    .toUpperCase()
    .slice(0, 2);
  if (!/^[A-Z]{2}$/.test(country))
    throw new TypeError('requeueCountry needs a two-letter country');
  const path = armyPath(stateFile);
  const state = readAcquisitionState(path);
  const unit = state.countries?.[country];
  if (!unit)
    return { country, requeued: false, reason: 'pays inconnu de la file' };
  const history = Array.isArray(unit.relaunches)
    ? unit.relaunches.filter(
        (at) => Number.isFinite(at) && now - at < 3_600_000,
      )
    : [];
  if (history.length >= maxPerHour)
    return {
      country,
      requeued: false,
      reason: `budget de relances épuisé (${maxPerHour}/h)`,
    };
  if (unit.lastRelaunchAt && now - unit.lastRelaunchAt < cooldownMs)
    return { country, requeued: false, reason: 'relance trop récente' };
  const targets = [];
  for (const key of ['census', 'macro']) {
    const part = unit[key];
    if (!part) continue;
    if (part.status === 'complete' || part.status === 'national') continue;
    const next = Number(part.nextAttemptAt) || 0;
    if (next <= now) continue;
    part.nextAttemptAt = 0;
    targets.push(key);
  }
  if (!targets.length)
    return {
      country,
      requeued: false,
      reason: 'rien à relancer (déjà dû ou terminé)',
    };
  unit.lastRelaunchAt = now;
  unit.relaunches = [...history, now].slice(-24);
  log(
    state,
    'info',
    `${country} : relance demandée par l’Ultron (${targets.join(', ')}).`,
    now,
  );
  writeJson(path, state);
  return { country, requeued: true, targets, at: now };
}

function censusProductFor(country) {
  const supported = (country.products || []).filter(
    (product) => product.supported,
  );
  for (const coverage of CENSUS_PRODUCT_PRIORITY) {
    const match = supported.find((product) => product.coverage === coverage);
    if (match) return match;
  }
  return supported[0] || null;
}

function macroValuesFor(country, snapshot) {
  const row = (snapshot?.countries || []).find(
    (entry) =>
      entry.iso2 === country ||
      entry.iso3 === country ||
      String(entry.iso2 || '').toUpperCase() === country,
  );
  if (!row) return { row: null, values: [], withAny: false, complete: false };
  const values = Object.entries(row.values || {}).filter(([, entry]) =>
    Number.isFinite(entry?.value),
  );
  return {
    row,
    values,
    withAny: values.length > 0,
    complete: values.length === WORLD_INDICATORS.length,
  };
}

/**
 * Build one unit per country. Even a country with no catalogued source gets a
 * unit: its census path is the administrative ladder, and its block is visible.
 */
export function buildAcquisitionPlan({
  censusPlan = buildCensusPlan(),
  macroSnapshot = readMacroWorldSnapshot(),
} = {}) {
  return censusPlan.map((country) => {
    const product = censusProductFor(country);
    const macro = macroValuesFor(country.country, macroSnapshot);
    const completePossible = Boolean(country.completePossible);
    return {
      ...country,
      census: {
        productId: product?.id || null,
        productLabel: product?.label || null,
        coverage: product ? coverageForProduct(product.id) : null,
        mode: product ? 'national' : 'subdivisions',
        subdivisionAfterNational: Boolean(product) && !completePossible,
        reason: product?.id
          ? null
          : country.blocker || 'Aucun produit bulk pour ce pays.',
      },
      macro: {
        mode: macro.withAny ? 'national' : 'subdivisions',
        indicators: macro.values.length,
        complete: macro.complete,
        row: macro.row,
        reason: macro.withAny
          ? null
          : 'Aucune valeur macro nationale dans le snapshot World Bank.',
      },
    };
  });
}

function mergePlan(state, plan, censusState = readCensusCorpsState()) {
  for (const country of plan) {
    state.countries[country.country] ??= {
      country: country.country,
      name: country.name,
      census: {
        status: 'pending',
        mode: country.census.mode,
        productId: country.census.productId,
        nationalDone: false,
        nationalTruncated: false,
        imported: 0,
        nationalImported: 0,
        attempts: 0,
        lastAttemptAt: null,
        nextAttemptAt: 0,
        lastError: null,
        subdivisions: {
          levelIndex: 0,
          cursor: 0,
          areas: [],
          imported: 0,
          attempts: 0,
          lastError: null,
        },
      },
      macro: {
        status: 'pending',
        mode: country.macro.mode,
        indicators: country.macro.indicators,
        attempts: 0,
        lastAttemptAt: null,
        nextAttemptAt: 0,
        lastError: null,
        candidates: [],
        subdivisions: {
          levelIndex: 0,
          cursor: 0,
          areas: [],
          attempts: 0,
          lastError: null,
        },
      },
    };
    const current = state.countries[country.country];
    current.name = country.name;
    current.register = country.register;
    current.registerAccess = country.registerAccess;
    current.completePossible = country.completePossible;
    const previousProduct = current.census.productId;
    current.census.productId = country.census.productId;
    // A country can gain a real national importer after an earlier cycle put
    // it on the subdivision path. A changed product means the old cursor is
    // stale: retry the whole national file first.
    if (
      country.census.productId &&
      !current.census.nationalDone &&
      (country.census.productId !== previousProduct ||
        current.census.mode !== 'national')
    ) {
      current.census.mode = 'national';
      current.census.status = 'pending';
      current.census.nextAttemptAt = 0;
      current.census.subdivisions = {
        levelIndex: 0,
        cursor: 0,
        areas: [],
        imported: 0,
        attempts: 0,
        lastError: null,
      };
    }
    current.census.mode ??= country.census.mode;
    current.census.subdivisionAfterNational =
      country.census.subdivisionAfterNational;
    // Adopt a national product already recorded by the census CLI/manual
    // path, so the army never downloads the same file twice and the dashboard
    // shows the real count immediately.
    if (country.census.productId && !current.census.nationalDone) {
      const prior =
        censusState?.countries?.[country.country]?.products?.[
          country.census.productId
        ];
      if (prior?.status === 'imported') {
        current.census.nationalDone = true;
        current.census.nationalImported = Number(prior.imported) || 0;
        current.census.imported = current.census.nationalImported;
        const coverage = coverageForProduct(country.census.productId);
        if (coverage === 'national') {
          current.census.status = 'complete';
          current.census.nextAttemptAt = Number.MAX_SAFE_INTEGER;
        } else {
          current.census.mode = 'subdivisions';
          current.census.status =
            coverage === 'active-national' ? 'active-only' : 'partial';
        }
      }
    }
    current.macro.mode ??= country.macro.mode;
    current.macro.indicators = country.macro.indicators;
    current.macro.reason = country.macro.reason;
    current.census.reason = country.census.reason;
  }
  return state;
}

function log(state, level, message, at) {
  state.log.push({ at, level, message: String(message).slice(0, 500) });
  state.log = state.log.slice(-120);
}

function nextDue(countryState, now) {
  const censusDue =
    countryState.census.status !== 'complete' &&
    (countryState.census.nextAttemptAt || 0) <= now;
  const macroDue =
    countryState.macro.status !== 'national' &&
    (countryState.macro.nextAttemptAt || 0) <= now;
  return {
    due: censusDue || macroDue,
    nextAt: Math.min(
      countryState.census.status === 'complete'
        ? Number.MAX_SAFE_INTEGER
        : countryState.census.nextAttemptAt || 0,
      countryState.macro.status === 'national'
        ? Number.MAX_SAFE_INTEGER
        : countryState.macro.nextAttemptAt || 0,
    ),
  };
}

function selectDue(plan, state, { limit, now }) {
  return plan
    .filter((country) => nextDue(state.countries[country.country], now).due)
    .sort((left, right) => {
      const a = nextDue(state.countries[left.country], now).nextAt;
      const b = nextDue(state.countries[right.country], now).nextAt;
      return a - b || left.country.localeCompare(right.country);
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 1, 40)));
}

function nextDivision(state) {
  const sub =
    state.subdivisions ||
    (state.subdivisions = {
      levelIndex: 0,
      cursor: 0,
      areas: [],
      imported: 0,
      attempts: 0,
      lastError: null,
    });
  return sub;
}

/**
 * Run the census half of one country unit. A national product is imported
 * whole whenever it exists. The administrative ladder is only used when the
 * country publishes no stable national file, or when the national product is
 * explicitly a federal/partial subset that needs local complements; a local
 * size ceiling is never a reason to replace the national register.
 */
export async function runCensusUnit({
  country,
  state,
  dbPath = censusDbPath(),
  maxBytes = DEFAULT_MAX_BYTES,
  maxRecords = DEFAULT_MAX_RECORDS,
  importProduct = importBulkProduct,
  recordImport = recordCensusImport,
  discover = discoverDivisions,
  fetchArea = fetchOsmBusinesses,
  importArea = importOsmBusinesses,
  priorState = readCensusCorpsState(),
  now = Date.now(),
} = {}) {
  if (!country?.census || !state?.census)
    throw new TypeError('A census unit needs a country and a state');
  const census = state.census;
  census.attempts = (census.attempts || 0) + 1;
  census.lastAttemptAt = now;

  if (census.status === 'complete') {
    census.nextAttemptAt = Number.MAX_SAFE_INTEGER;
    return {
      status: 'complete',
      imported: census.imported || 0,
      skipped: true,
    };
  }

  // A manual/CLI import may already be recorded in the census corps state.
  // Adopt it instead of downloading the same national file again.
  if (census.productId && !census.nationalDone) {
    const prior =
      priorState?.countries?.[country.country]?.products?.[census.productId];
    if (prior?.status === 'imported') {
      census.nationalDone = true;
      census.nationalImported = Number(prior.imported) || 0;
      census.imported = census.nationalImported;
      const coverage = coverageForProduct(census.productId);
      if (coverage === 'national') {
        census.status = 'complete';
        census.nextAttemptAt = Number.MAX_SAFE_INTEGER;
        return {
          status: 'complete',
          imported: census.imported,
          national: true,
          adopted: true,
        };
      }
      census.mode = 'subdivisions';
      census.status =
        coverage === 'active-national' ? 'active-only' : 'partial';
    }
  }

  if (census.nationalTruncated) {
    census.status = census.imported ? 'partial' : 'blocked';
    census.mode = 'national';
    census.nextAttemptAt = now + RETRY_MS;
    return {
      status: census.status,
      imported: census.imported || 0,
      national: true,
      truncated: true,
    };
  }

  if (census.mode === 'national' && census.productId && !census.nationalDone) {
    try {
      const result = await importProduct(census.productId, {
        dbPath,
        maxBytes,
        maxRecords,
      });
      census.nationalDone = true;
      census.nationalImported = Number(result?.written) || 0;
      census.imported = (census.imported || 0) + (Number(result?.written) || 0);
      try {
        recordImport({
          productId: census.productId,
          result,
          now,
        });
      } catch (error) {
        census.lastError = errorText(error);
      }
      const coverage = coverageForProduct(census.productId);
      if (!result?.truncated && coverage === 'national') {
        census.status = 'complete';
        census.nextAttemptAt = Number.MAX_SAFE_INTEGER;
        census.lastError = null;
        return {
          status: 'complete',
          imported: census.imported,
          national: true,
          truncated: false,
        };
      }
      if (result?.truncated) {
        // A truncated national import is not a reason to look for a smaller
        // administrative unit. Keep the national path and make the explicit
        // ceiling visible; the operator can raise it and the unit retries.
        census.nationalTruncated = true;
        census.status = 'partial';
        census.mode = 'national';
        census.lastError =
          'Import national tronqué par un plafond explicite ; le registre national complet doit être repris, les subdivisions ne le remplacent pas.';
        census.nextAttemptAt = now + RETRY_MS;
        return {
          status: 'partial',
          imported: census.imported,
          national: true,
          truncated: true,
        };
      }
      census.status =
        coverage === 'active-national' ? 'active-only' : 'partial';
      census.lastError =
        'Couverture nationale non complète ; les subdivisions complètent le registre, elles ne le remplacent pas.';
      census.mode = 'subdivisions';
    } catch (error) {
      census.lastError = errorText(error);
      const noNationalFile =
        error instanceof CensusSkip && NO_NATIONAL_FILE_CODES.has(error.code);
      if (noNationalFile) {
        // The country does not publish one usable national file. Searching
        // states/regions/... is the correct next step, not a size shortcut.
        census.mode = 'subdivisions';
        census.status = 'partial';
        census.nextAttemptAt = now + RETRY_MS;
      } else {
        // The national file exists (or the national request failed): keep the
        // national path. Subdivisions must not silently replace a whole
        // register because of a local byte/record ceiling or a transient error.
        census.mode = 'national';
        census.status = census.imported ? 'partial' : 'blocked';
        census.nextAttemptAt = now + RETRY_MS;
        return {
          status: census.status,
          imported: census.imported || 0,
          national: true,
          error: census.lastError,
        };
      }
    }
  }

  if (census.status === 'complete') {
    census.nextAttemptAt = Number.MAX_SAFE_INTEGER;
    return { status: 'complete', imported: census.imported || 0 };
  }

  const sub = nextDivision(census);
  for (let guard = 0; guard <= DIVISION_LEVELS.length; guard += 1) {
    const level = DIVISION_LEVELS[sub.levelIndex];
    if (!level) {
      census.status = census.imported ? 'partial' : 'blocked';
      census.lastError =
        'Tous les échelons administratifs ont été tentés, sans source complète.';
      census.nextAttemptAt = now + EXHAUSTED_MS;
      return {
        status: census.status,
        imported: census.imported || 0,
        exhausted: true,
      };
    }
    if (!Array.isArray(sub.areas) || !sub.areas.length) {
      try {
        sub.areas = await discover(country.country, {
          level: level.key,
          limit: 50,
          now,
        });
        sub.cursor = 0;
      } catch (error) {
        sub.lastError = String(error?.message || error).slice(0, 400);
        census.status = census.imported ? 'partial' : 'blocked';
        census.lastError = `Découverte ${level.label}: ${sub.lastError}`;
        census.nextAttemptAt = now + RETRY_MS;
        return {
          status: census.status,
          imported: census.imported || 0,
          error: sub.lastError,
        };
      }
      if (!sub.areas.length) {
        sub.levelIndex += 1;
        continue;
      }
    }
    // Un état repris peut avoir un curseur au-delà de la liste (interruption
    // entre le dernier import et la remise à zéro). Sans cette garde, `area`
    // est indéfini et le gestionnaire d'erreur lève lui-même sur `area.name`,
    // si bien que le pays s'arrête sur « Cannot read properties of undefined ».
    if (sub.cursor >= sub.areas.length) {
      sub.levelIndex += 1;
      sub.areas = [];
      sub.cursor = 0;
      continue;
    }
    const area = sub.areas[sub.cursor];
    sub.cursor += 1;
    sub.attempts = (sub.attempts || 0) + 1;
    try {
      const companies = await fetchArea(area, {
        country: country.country,
        limit: 200,
      });
      const result = await importArea(companies, { dbPath });
      sub.imported = (sub.imported || 0) + (Number(result?.written) || 0);
      census.imported = (census.imported || 0) + (Number(result?.written) || 0);
      census.status = 'partial';
      census.lastError =
        'Collecte infranationale OpenStreetMap : partielle, jamais un registre complet.';
      sub.lastError = null;
      if (sub.cursor >= sub.areas.length) {
        sub.levelIndex += 1;
        sub.areas = [];
        sub.cursor = 0;
      }
      census.nextAttemptAt = now + RETRY_MS;
      return {
        status: census.status,
        imported: census.imported,
        area: area.name,
        level: area.level,
        written: Number(result?.written) || 0,
      };
    } catch (error) {
      sub.lastError = String(error?.message || error).slice(0, 400);
      census.lastError = `${area?.name || 'zone inconnue'}: ${sub.lastError}`;
      census.status = census.imported ? 'partial' : 'blocked';
      census.nextAttemptAt = now + RETRY_MS;
      return {
        status: census.status,
        imported: census.imported || 0,
        error: sub.lastError,
      };
    }
  }
  census.status = census.imported ? 'partial' : 'blocked';
  census.nextAttemptAt = now + EXHAUSTED_MS;
  return {
    status: census.status,
    imported: census.imported || 0,
    exhausted: true,
  };
}

async function findMacroSourcesForArea(
  country,
  area,
  { fetchImpl = fetch } = {},
) {
  const catalog = await loadMacroWorldPortals({ fetchImpl });
  const portal = (catalog.portals || []).find(
    (entry) =>
      entry.countryCode === country &&
      Array.isArray(entry.apiCandidates) &&
      entry.apiCandidates.length,
  );
  if (!portal) return { candidates: [], portal: null };
  const query = `${area.name} population`;
  const target = `${portal.apiCandidates[0]}?q=${encodeURIComponent(query)}&rows=5`;
  const response = await fetchImpl(target, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Sextant macro army/1.0',
    },
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok)
    throw new Error(`HTTP ${response.status} on ${portal.title}`);
  const payload = await response.json();
  return {
    candidates: parseMacroResults(payload, portal, country),
    portal,
  };
}

/**
 * Run the macro half of one country unit. National World Bank values are
 * already fetched by the global macro agent; a country with missing or partial
 * data searches its own portals at the next administrative level.
 */
export async function runMacroUnit({
  country,
  state,
  discover = discoverDivisions,
  findSources = findMacroSourcesForArea,
  now = Date.now(),
} = {}) {
  if (!country?.macro || !state?.macro)
    throw new TypeError('A macro unit needs a country and a state');
  const macro = state.macro;
  macro.attempts = (macro.attempts || 0) + 1;
  macro.lastAttemptAt = now;
  macro.indicators = country.macro.indicators;
  if (country.macro.complete) {
    macro.status = 'national';
    macro.nextAttemptAt = Number.MAX_SAFE_INTEGER;
    macro.lastError = null;
    return { status: 'national', indicators: macro.indicators };
  }
  if (country.macro.mode === 'national') {
    macro.status = 'partial';
    macro.lastError =
      'Valeurs nationales partielles : recherche de sources infranationales.';
  } else {
    macro.status = 'partial';
    macro.lastError = country.macro.reason || 'Aucune valeur nationale.';
  }

  const sub = nextDivision(macro);
  for (let guard = 0; guard <= DIVISION_LEVELS.length; guard += 1) {
    const level = DIVISION_LEVELS[sub.levelIndex];
    if (!level) {
      macro.status = macro.candidates?.length ? 'candidate' : 'blocked';
      macro.lastError = 'Aucune source macro trouvée à aucun échelon.';
      macro.nextAttemptAt = now + EXHAUSTED_MS;
      return {
        status: macro.status,
        candidates: macro.candidates?.length || 0,
      };
    }
    if (!Array.isArray(sub.areas) || !sub.areas.length) {
      try {
        sub.areas = await discover(country.country, {
          level: level.key,
          limit: 50,
          now,
        });
        sub.cursor = 0;
      } catch (error) {
        sub.lastError = String(error?.message || error).slice(0, 400);
        macro.status = 'partial';
        macro.lastError = `Découverte ${level.label}: ${sub.lastError}`;
        macro.nextAttemptAt = now + RETRY_MS;
        return {
          status: macro.status,
          candidates: macro.candidates?.length || 0,
        };
      }
      if (!sub.areas.length) {
        sub.levelIndex += 1;
        continue;
      }
    }
    if (sub.cursor >= sub.areas.length) {
      sub.levelIndex += 1;
      sub.areas = [];
      sub.cursor = 0;
      continue;
    }
    const area = sub.areas[sub.cursor];
    sub.cursor += 1;
    sub.attempts = (sub.attempts || 0) + 1;
    try {
      const found = await findSources(country.country, area);
      const candidates = Array.isArray(found?.candidates)
        ? found.candidates
        : [];
      const prior = new Map(
        (macro.candidates || []).map((candidate) => [candidate.url, candidate]),
      );
      for (const candidate of candidates) {
        if (candidate?.url) prior.set(candidate.url, candidate);
      }
      macro.candidates = [...prior.values()].slice(-120);
      macro.status = macro.candidates.length ? 'candidate' : 'partial';
      macro.lastError = macro.candidates.length
        ? null
        : `Aucun jeu macro pour ${area.name}.`;
      if (sub.cursor >= sub.areas.length) {
        sub.levelIndex += 1;
        sub.areas = [];
        sub.cursor = 0;
      }
      macro.nextAttemptAt = now + RETRY_MS;
      return {
        status: macro.status,
        candidates: macro.candidates.length,
        area: area.name,
        level: area.level,
      };
    } catch (error) {
      sub.lastError = String(error?.message || error).slice(0, 400);
      macro.lastError = `${area?.name || 'zone inconnue'}: ${sub.lastError}`;
      macro.status = macro.candidates?.length ? 'candidate' : 'partial';
      macro.nextAttemptAt = now + RETRY_MS;
      return {
        status: macro.status,
        candidates: macro.candidates?.length || 0,
        error: sub.lastError,
      };
    }
  }
  macro.status = macro.candidates?.length ? 'candidate' : 'blocked';
  macro.nextAttemptAt = now + EXHAUSTED_MS;
  return { status: macro.status, candidates: macro.candidates?.length || 0 };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.max(1, Math.min(Number(limit) || 1, items.length)) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

/** One bounded pass; each country unit keeps its own cursor and retry time. */
export async function runAcquisitionCycle({
  stateFile,
  plan,
  limitCountries = Number(process.env.GEV_ACQUISITION_COUNTRIES) ||
    ACQUISITION_COUNTRIES_PER_CYCLE,
  concurrency = Number(process.env.GEV_ACQUISITION_CONCURRENCY) ||
    ACQUISITION_CONCURRENCY,
  dbPath = censusDbPath(),
  maxBytes = DEFAULT_MAX_BYTES,
  maxRecords = DEFAULT_MAX_RECORDS,
  now = Date.now(),
  ...injected
} = {}) {
  const path = armyPath(stateFile);
  const state = readAcquisitionState(path);
  const roster = plan || buildAcquisitionPlan();
  mergePlan(state, roster);
  const selected = selectDue(roster, state, {
    limit: limitCountries,
    now,
  });
  const results = await mapLimit(selected, concurrency, async (country) => {
    const countryState = state.countries[country.country];
    const result = { country: country.country, name: country.name };
    try {
      result.census = await runCensusUnit({
        country,
        state: countryState,
        dbPath,
        maxBytes,
        maxRecords,
        now,
        ...injected,
      });
    } catch (error) {
      countryState.census.lastError = String(error?.message || error).slice(
        0,
        400,
      );
      countryState.census.nextAttemptAt = now + RETRY_MS;
      result.census = { status: 'error', error: countryState.census.lastError };
    }
    try {
      result.macro = await runMacroUnit({
        country,
        state: countryState,
        now,
        ...(injected.discover ? { discover: injected.discover } : {}),
        ...(injected.findMacroSources
          ? { findSources: injected.findMacroSources }
          : {}),
      });
    } catch (error) {
      countryState.macro.lastError = String(error?.message || error).slice(
        0,
        400,
      );
      countryState.macro.nextAttemptAt = now + RETRY_MS;
      result.macro = { status: 'error', error: countryState.macro.lastError };
    }
    countryState.lastAttemptAt = now;
    countryState.nextAttemptAt = Math.min(
      countryState.census.nextAttemptAt || Number.MAX_SAFE_INTEGER,
      countryState.macro.nextAttemptAt || Number.MAX_SAFE_INTEGER,
    );
    writeJson(path, state);
    return result;
  });
  state.runs = (state.runs || 0) + 1;
  state.lastRunAt = now;
  state.lastCountries = selected.map((country) => country.country);
  log(
    state,
    'info',
    `${selected.length} unités pays traitées (${state.runs} cycles).`,
    now,
  );
  writeJson(path, state);
  return { state, results, selected: selected.length, plan: roster };
}

export function acquisitionStatus({
  state = readAcquisitionState(),
  plan = buildAcquisitionPlan(),
  running = countryAcquisitionRunning(),
  startedAt: startedAtArg = startedAt,
  intervalMs = ACQUISITION_ARMY_INTERVAL_MS,
} = {}) {
  const merged = mergePlan(
    {
      ...emptyState(),
      ...state,
      countries: { ...(state.countries || {}) },
      log: [...(state.log || [])],
    },
    plan,
  );
  const counts = {
    complete: 0,
    partial: 0,
    'active-only': 0,
    blocked: 0,
    candidate: 0,
    pending: 0,
  };
  const macroCounts = {
    national: 0,
    partial: 0,
    candidate: 0,
    blocked: 0,
    pending: 0,
  };
  let imported = 0;
  let macroCandidates = 0;
  for (const country of plan) {
    const current = merged.countries[country.country];
    const censusStatus = current?.census?.status || 'pending';
    counts[censusStatus] = (counts[censusStatus] || 0) + 1;
    imported += Number(current?.census?.imported) || 0;
    const macroStatus = current?.macro?.status || 'pending';
    macroCounts[macroStatus] = (macroCounts[macroStatus] || 0) + 1;
    macroCandidates += Array.isArray(current?.macro?.candidates)
      ? current.macro.candidates.length
      : 0;
  }
  return {
    version: ACQUISITION_ARMY_VERSION,
    running,
    startedAt: startedAtArg,
    intervalMs,
    nextRunAt:
      merged.lastRunAt && intervalMs
        ? new Date(merged.lastRunAt + intervalMs).toISOString()
        : null,
    runs: merged.runs || 0,
    lastRunAt: merged.lastRunAt || null,
    countries: plan.length,
    selectedLastRun: merged.lastCountries || [],
    imported,
    macroCandidates,
    census: counts,
    macro: macroCounts,
    due: plan.filter(
      (country) => nextDue(merged.countries[country.country], Date.now()).due,
    ).length,
    countriesStatus: plan.map((country) => {
      const current = merged.countries[country.country] || {};
      return {
        country: country.country,
        name: country.name,
        register: country.register,
        census: {
          status: current.census?.status || 'pending',
          mode: current.census?.mode || country.census.mode,
          product: country.census.productId,
          reason: country.census.reason,
          imported: current.census?.imported || 0,
          level:
            DIVISION_LEVELS[current.census?.subdivisions?.levelIndex || 0]
              ?.key || null,
          lastError: current.census?.lastError || null,
          nextAttemptAt: current.census?.nextAttemptAt || null,
        },
        macro: {
          status: current.macro?.status || 'pending',
          indicators: country.macro.indicators,
          reason: country.macro.reason,
          candidates: current.macro?.candidates?.length || 0,
          lastError: current.macro?.lastError || null,
          nextAttemptAt: current.macro?.nextAttemptAt || null,
        },
      };
    }),
    errors: (merged.log || [])
      .filter((entry) => entry.level === 'error')
      .slice(-10),
    note: 'Une unité logique par pays. Le registre national est importé en entier dès qu’il existe, même volumineux. Les échelons administratifs (État, région, département, ville, quartier) ne servent qu’à chercher un registre qui n’existe qu’en dessous du national, ou à compléter une couverture fédérale/partielle. Les données OSM sont explicitement partielles et ne comptent jamais comme un recensement national.',
  };
}

let timer = null;
let interval = null;
let startedAt = null;
let runInFlight = null;
let options = {};

/** Start the 24/7 army with the app. One cycle never overlaps another. */
export function startCountryAcquisitionArmy({
  intervalMs: requestedInterval = Number(
    process.env.GEV_ACQUISITION_INTERVAL_MS,
  ) || ACQUISITION_ARMY_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_ACQUISITION_DELAY_MS) ||
    ACQUISITION_ARMY_DELAY_MS,
  ...rest
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return acquisitionStatus({ running: false });
  if (process.env.GEV_ACQUISITION_ARMY === '0')
    return acquisitionStatus({ running: false });
  options = { ...options, ...rest };
  if (timer || interval || runInFlight)
    return acquisitionStatus({ running: true });
  // The national macro snapshot is the input for every country's macro unit.
  // Starting it here makes the acquisition army self-sufficient in the app.
  startMacroWorldAgent();
  const every = Math.max(
    60_000,
    Number(requestedInterval) || ACQUISITION_ARMY_INTERVAL_MS,
  );
  startedAt = new Date().toISOString();
  const run = () => {
    if (runInFlight) return;
    runInFlight = runAcquisitionCycle(options)
      .catch(() => {})
      .finally(() => {
        runInFlight = null;
      });
  };
  timer = setTimeout(
    () => {
      timer = null;
      run();
      interval = setInterval(run, every);
      interval.unref?.();
    },
    Math.max(0, initialDelayMs),
  );
  timer.unref?.();
  return acquisitionStatus({
    running: true,
    startedAt,
    intervalMs: every,
  });
}

export function stopCountryAcquisitionArmy() {
  if (timer) clearTimeout(timer);
  if (interval) clearInterval(interval);
  timer = null;
  interval = null;
  startedAt = null;
  runInFlight = null;
  options = {};
  return acquisitionStatus({ running: false });
}

export function countryAcquisitionRunning() {
  return Boolean(timer || interval || runInFlight);
}

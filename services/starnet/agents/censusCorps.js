/**
 * The census corps: a 24/7, country-by-country acquisition loop.
 *
 * It is deliberately different from the older "country army" census role. That
 * role seeded sector searches at a capital and could never produce a national
 * register. This corps works on registers:
 *
 *   1. build a plan for every country (complete product, partial product,
 *      unsupported product, or explicit block);
 *   2. import a complete product, one product at a time, into an isolated book;
 *   3. record the exact status and the exact blocker;
 *   4. retry safely, and never call a partial source "complete".
 *
 * The loop is opt-out (`GEV_CENSUS_CORPS=0`) and bounded (one country/product
 * per cycle by default) so a 1 GB register cannot starve the web server.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { BULK_BLOCKED, BULK_DIRECTORIES } from './bulkDirectories.js';
import { buildCountryUnits } from './countryArmy.js';
import {
  CensusSkip,
  coverageForProduct,
  hasImporter,
  importBulkProduct,
} from './censusImporters.js';

export const CENSUS_CORPS_VERSION = 1;
export const CENSUS_CORPS_INTERVAL_MS = 15 * 60_000;
export const CENSUS_CORPS_DELAY_MS = 60_000;
export const CENSUS_CORPS_COUNTRIES_PER_CYCLE = 1;
const RETRY_BASE_MS = 6 * 3_600_000;
const RETRY_MAX_MS = 7 * 86_400_000;

const OPEN_ACCESS = new Set(['open-bulk', 'open-api']);

export function censusCorpsPath(file) {
  return resolve(
    file ||
      process.env.GEV_CENSUS_CORPS_STATE ||
      '.gev/agents/census-corps.json',
  );
}

export function censusDbPath(file) {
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

function emptyState() {
  return {
    version: CENSUS_CORPS_VERSION,
    runs: 0,
    lastRunAt: null,
    countries: {},
    log: [],
  };
}

export function readCensusCorpsState(file) {
  const parsed = readJson(censusCorpsPath(file));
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

function productState(countryState, productId) {
  countryState.products ??= {};
  countryState.products[productId] ??= {
    status: 'pending',
    attempts: 0,
    imported: 0,
    read: 0,
    skipped: 0,
    lastError: null,
    lastAttemptAt: null,
    nextAttemptAt: 0,
  };
  return countryState.products[productId];
}

/**
 * Build the full roster. Every country gets one entry, including the ones with
 * no machine-readable register: those are the `blocked` entries the operator
 * must see instead of a silent omission.
 */
export function buildCensusPlan({
  units = buildCountryUnits(),
  products = BULK_DIRECTORIES,
  blocked = BULK_BLOCKED,
} = {}) {
  return units
    .map((unit) => {
      const country = String(unit.country || '').toUpperCase();
      const entries = products
        .filter((product) => product.country === country)
        .map((product) => ({
          id: product.id,
          label: product.label,
          operator: product.operator || null,
          access: product.access,
          coverage: coverageForProduct(product.id),
          supported: hasImporter(product.id),
          note: product.note || null,
        }));
      const national = entries.filter((entry) => entry.coverage === 'national');
      const active = entries.filter(
        (entry) => entry.coverage === 'active-national',
      );
      const supported = entries.filter((entry) => entry.supported);
      const blockers = (blocked || []).filter(
        (entry) => entry.country === country,
      );
      const openAccess = OPEN_ACCESS.has(unit.registerAccess);
      let status = 'blocked';
      if (
        supported.some((entry) =>
          ['national', 'active-national'].includes(entry.coverage),
        )
      )
        status = 'ready';
      else if (supported.length) status = 'partial-ready';
      else if (entries.length || openAccess) status = 'needs-adapter';
      // A documented paid/licence blocker is a blocked country, not a source
      // waiting for an adapter. Keep that distinction visible.
      if (blockers.length && !supported.length) status = 'blocked';

      let blocker = null;
      if (blockers.length)
        blocker = blockers
          .map((entry) => `${entry.requires}: ${entry.note || ''}`.trim())
          .join(' · ');
      else if (!entries.length && !openAccess)
        blocker = unit.registerAccess
          ? `Accès ${unit.registerAccess} sans produit bulk dans le catalogue.`
          : 'Aucun registre catalogué pour ce pays.';
      else if (status === 'needs-adapter')
        blocker =
          'Produit catalogué mais aucun importeur branché dans ce build.';
      else if (status === 'partial-ready')
        blocker = `Source partielle (${[
          ...new Set(supported.map((entry) => entry.coverage)),
        ].join(', ')}) : toutes les entreprises du pays ne sont pas couvertes.`;
      else if (!national.length && active.length)
        blocker =
          'Fichier actif seulement : les sociétés fermées ne sont pas incluses.';
      else if (!entries.length) blocker = 'Aucun produit bulk catalogué.';

      return {
        country,
        name: unit.name || country,
        register: unit.register || null,
        registerAccess: unit.registerAccess || null,
        strategy:
          entries.length > 0
            ? 'bulk'
            : openAccess
              ? 'api-or-portal'
              : 'blocked',
        status,
        blocker,
        products: entries,
        completePossible: national.some((entry) => entry.supported),
        activeOnlyPossible: active.some((entry) => entry.supported),
        supportedProducts: supported.length,
      };
    })
    .sort((left, right) => left.country.localeCompare(right.country));
}

function productStatusFor(countryState, productId) {
  return countryState.products?.[productId]?.status || 'pending';
}

function countryStatusFromState(planCountry, countryState) {
  const products = countryState.products || {};
  const imported = Object.entries(products).filter(
    ([, state]) => state.status === 'imported',
  );
  if (imported.some(([id]) => coverageForProduct(id) === 'national'))
    return 'complete';
  if (imported.some(([id]) => coverageForProduct(id) === 'active-national'))
    return 'active-only';
  if (imported.length) return 'partial';
  // A country with no supported product stays blocked/needs-adapter even if
  // its catalogue row has a pending slot; a pending slot is not a census.
  if (['blocked', 'needs-adapter'].includes(planCountry.status)) {
    return planCountry.status;
  }
  const pending = Object.values(products).some((state) =>
    ['pending', 'importing', 'retrying'].includes(state.status),
  );
  if (pending) return 'pending';
  const failed = Object.values(products).some(
    (state) => state.status === 'failed',
  );
  if (failed) return 'failed';
  const deferred = Object.values(products).some(
    (state) => state.status === 'deferred',
  );
  if (deferred) return 'deferred';
  return planCountry.status;
}

function recountCountryImported(countryState) {
  countryState.imported = Object.values(countryState.products || {}).reduce(
    (sum, product) => sum + (Number(product.imported) || 0),
    0,
  );
  return countryState.imported;
}

function mergePlanIntoState(state, plan) {
  for (const country of plan) {
    state.countries[country.country] ??= {
      country: country.country,
      name: country.name,
      products: {},
      lastAttemptAt: null,
      lastSuccessAt: null,
      imported: 0,
      status: country.status,
    };
    const current = state.countries[country.country];
    current.name = country.name;
    current.planStatus = country.status;
    current.blocker = country.blocker;
    current.register = country.register;
    current.registerAccess = country.registerAccess;
    current.strategy = country.strategy;
    current.completePossible = country.completePossible;
    current.activeOnlyPossible = country.activeOnlyPossible;
    current.supportedProducts = country.supportedProducts;
    for (const product of country.products) productState(current, product.id);
    current.status = countryStatusFromState(country, current);
  }
  return state;
}

function nextDueProduct(country, countryState, now) {
  const supported = country.products.filter((product) => product.supported);
  return supported.find((product) => {
    const state = countryState.products?.[product.id];
    if (!state) return true;
    if (state.status === 'imported') return false;
    if (state.status === 'blocked' || state.status === 'manual') return false;
    if (state.nextAttemptAt && state.nextAttemptAt > now) return false;
    return true;
  });
}

function log(state, level, message, at) {
  state.log.push({
    at,
    level,
    message: String(message).slice(0, 500),
  });
  state.log = state.log.slice(-80);
}

/**
 * One bounded cycle. `importProduct` and `now` are injectable so the scheduler
 * can be tested without touching the network or the book.
 */
export async function runCensusCycle({
  stateFile,
  plan,
  importProduct = importBulkProduct,
  dbPath = censusDbPath(),
  limitCountries = Number(process.env.GEV_CENSUS_COUNTRIES_PER_CYCLE) ||
    CENSUS_CORPS_COUNTRIES_PER_CYCLE,
  maxBytes,
  maxRecords,
  now = Date.now(),
} = {}) {
  const path = censusCorpsPath(stateFile);
  const state = readCensusCorpsState(path);
  const roster = plan || buildCensusPlan();
  mergePlanIntoState(state, roster);

  const ready = roster
    .filter((country) => ['ready', 'partial-ready'].includes(country.status))
    .filter((country) =>
      nextDueProduct(country, state.countries[country.country], now),
    )
    .sort((left, right) => {
      const a = state.countries[left.country]?.lastAttemptAt || 0;
      const b = state.countries[right.country]?.lastAttemptAt || 0;
      return a - b || left.country.localeCompare(right.country);
    })
    .slice(0, Math.max(1, Math.min(Number(limitCountries) || 1, 20)));

  const results = [];
  for (const country of ready) {
    const countryState = state.countries[country.country];
    const product = nextDueProduct(country, countryState, now);
    if (!product) continue;
    const slot = productState(countryState, product.id);
    countryState.lastAttemptAt = now;
    slot.status = 'importing';
    slot.attempts += 1;
    slot.lastAttemptAt = now;
    slot.lastError = null;
    writeJson(path, state);

    try {
      const imported = await importProduct(product.id, {
        dbPath,
        ...(Number.isFinite(maxBytes) ? { maxBytes } : {}),
        ...(Number.isFinite(maxRecords) ? { maxRecords } : {}),
      });
      slot.imported = Number(imported?.written) || 0;
      slot.read = Number(imported?.read) || 0;
      slot.skipped = Number(imported?.skipped) || 0;
      slot.bytes = Number(imported?.bytes) || null;
      slot.finishedAt = now;
      if (imported?.truncated) {
        slot.status = 'deferred';
        slot.lastError =
          'Plafond local de lignes atteint : import partiel, pays non marqué complet. Augmenter GEV_CENSUS_MAX_RECORDS pour finir.';
        slot.nextAttemptAt = now + RETRY_MAX_MS;
        log(
          state,
          'error',
          `${country.country} · ${product.id}: ${slot.lastError}`,
          now,
        );
      } else {
        slot.status = 'imported';
        slot.nextAttemptAt = Number.MAX_SAFE_INTEGER;
        slot.lastError = null;
        countryState.lastSuccessAt = now;
        recountCountryImported(countryState);
        log(
          state,
          'info',
          `${country.country} · ${product.id}: ${slot.imported.toLocaleString('fr-FR')} fiches importées.`,
          now,
        );
      }
    } catch (error) {
      const code = error?.code || 'error';
      const message = String(error?.message || error).slice(0, 500);
      slot.lastError = message;
      if (code === 'too-large') {
        slot.status = 'deferred';
        slot.nextAttemptAt = now + 24 * 3_600_000;
      } else if (code === 'manual' || code === 'index') {
        slot.status = 'manual';
        slot.nextAttemptAt = now + RETRY_MAX_MS;
      } else if (code === 'needs-adapter') {
        slot.status = 'blocked';
        slot.nextAttemptAt = Number.MAX_SAFE_INTEGER;
      } else {
        slot.status = 'failed';
        slot.nextAttemptAt =
          now + Math.min(RETRY_BASE_MS * slot.attempts, RETRY_MAX_MS);
      }
      log(
        state,
        'error',
        `${country.country} · ${product.id}: ${message}`,
        now,
      );
    }
    countryState.status = countryStatusFromState(country, countryState);
    results.push({
      country: country.country,
      product: product.id,
      status: slot.status,
      imported: slot.imported,
      error: slot.lastError,
    });
    writeJson(path, state);
  }

  // Recompute every country after the cycle so a completed product is visible
  // immediately and a blocked country keeps its explicit reason.
  for (const country of roster)
    state.countries[country.country].status = countryStatusFromState(
      country,
      state.countries[country.country],
    );
  state.runs += 1;
  state.lastRunAt = now;
  writeJson(path, state);
  return { state, results, selected: ready.length, plan: roster };
}

/** Record a successful import made outside a scheduled cycle (CLI, manual run). */
export function recordCensusImport({
  stateFile,
  plan = buildCensusPlan(),
  productId,
  result,
  now = Date.now(),
} = {}) {
  const path = censusCorpsPath(stateFile);
  const state = readCensusCorpsState(path);
  mergePlanIntoState(state, plan);
  const country = plan.find((entry) =>
    entry.products.some((product) => product.id === productId),
  );
  if (!country) {
    // Produit multi-pays (GLEIF) : aucune case pays ne le porte. On consigne
    // l'import dans un registre global plutôt que de le faire passer pour un
    // registre national achevé.
    state.global = { ...(state.global || {}) };
    state.global[productId] = {
      imported: Number(result?.written) || 0,
      read: Number(result?.read) || 0,
      skipped: Number(result?.skipped) || 0,
      checksum: result?.checksum || null,
      finishedAt: now,
    };
    writeJson(path, state);
    return state;
  }
  const countryState = state.countries[country.country];
  const slot = productState(countryState, productId);
  slot.imported = Number(result?.written) || 0;
  slot.read = Number(result?.read) || 0;
  slot.skipped = Number(result?.skipped) || 0;
  slot.bytes = Number(result?.bytes) || null;
  slot.lastAttemptAt = now;
  slot.finishedAt = now;
  countryState.lastAttemptAt = now;
  if (result?.truncated) {
    slot.truncated = true;
    slot.limit = Number(result?.limit) || null;
    slot.status = 'deferred';
    slot.lastError =
      'Plafond local de lignes atteint : import partiel, pays non marqué complet.';
    slot.nextAttemptAt = now + RETRY_MAX_MS;
    log(
      state,
      'error',
      `${country.country} · ${productId}: ${slot.lastError}`,
      now,
    );
  } else {
    // A full import must forget the cap of a previous, partial run; otherwise
    // the panel keeps saying "plafonné à 2 000 000" over a complete register.
    slot.truncated = false;
    slot.limit = null;
    slot.note = null;
    slot.status = 'imported';
    slot.lastError = null;
    slot.nextAttemptAt = Number.MAX_SAFE_INTEGER;
    countryState.lastSuccessAt = now;
    recountCountryImported(countryState);
    log(
      state,
      'info',
      `${country.country} · ${productId}: ${slot.imported.toLocaleString('fr-FR')} fiches importées (manuel).`,
      now,
    );
  }
  countryState.status = countryStatusFromState(country, countryState);
  state.lastRunAt = now;
  writeJson(path, state);
  return state;
}

export function censusCorpsStatus({
  state = readCensusCorpsState(),
  plan = buildCensusPlan(),
  running = false,
  startedAt = null,
  intervalMs = CENSUS_CORPS_INTERVAL_MS,
} = {}) {
  const merged = mergePlanIntoState(
    {
      ...emptyState(),
      ...state,
      countries: { ...(state.countries || {}) },
      log: [...(state.log || [])],
    },
    plan,
  );
  const counts = {};
  for (const country of plan) {
    const status = merged.countries[country.country]?.status || country.status;
    counts[status] = (counts[status] || 0) + 1;
  }
  const products = {};
  let importedRecords = 0;
  for (const country of plan) {
    for (const [id, product] of Object.entries(
      merged.countries[country.country]?.products || {},
    )) {
      products[product.status || 'pending'] =
        (products[product.status || 'pending'] || 0) + 1;
      importedRecords += Number(product.imported) || 0;
      void id;
    }
  }
  return {
    version: CENSUS_CORPS_VERSION,
    running,
    startedAt,
    intervalMs,
    nextRunAt:
      merged.lastRunAt && intervalMs
        ? new Date(merged.lastRunAt + intervalMs).toISOString()
        : null,
    runs: merged.runs || 0,
    lastRunAt: merged.lastRunAt || null,
    countries: plan.length,
    complete: counts.complete || 0,
    activeOnly: counts['active-only'] || 0,
    partial: counts.partial || 0,
    blocked: counts.blocked || 0,
    needsAdapter: counts['needs-adapter'] || 0,
    pending: counts.pending || 0,
    failed: counts.failed || 0,
    deferred: counts.deferred || 0,
    importedRecords,
    products,
    counts,
    errors: (merged.log || [])
      .filter((entry) => entry.level === 'error')
      .slice(-8),
    countriesStatus: plan.map((country) => {
      const current = merged.countries[country.country] || {};
      return {
        country: country.country,
        name: country.name,
        register: country.register,
        registerAccess: country.registerAccess,
        status: current.status || country.status,
        blocker:
          (current.status || country.status) === 'complete'
            ? null
            : country.blocker,
        completePossible: country.completePossible,
        activeOnlyPossible: country.activeOnlyPossible,
        products: Object.entries(current.products || {}).map(([id, value]) => ({
          id,
          status: value.status,
          imported: value.imported || 0,
          lastError: value.lastError || null,
        })),
      };
    }),
    note: 'Un pays n’est « complete » que si un fichier national incluant les entités fermées a été importé. « active-only » ne contient que les entités actives. Les autres statuts sont explicites et ne sont jamais comptés comme un recensement complet.',
  };
}

let timer = null;
let startedAt = null;
let intervalMs = CENSUS_CORPS_INTERVAL_MS;
let runInFlight = null;
let options = {};

/** Schedule one cycle after another; a cycle never overlaps itself. */
export function startCensusCorps({
  intervalMs: requestedInterval = Number(
    process.env.GEV_CENSUS_CORPS_INTERVAL_MS,
  ) || CENSUS_CORPS_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_CENSUS_CORPS_DELAY_MS) ||
    CENSUS_CORPS_DELAY_MS,
  ...rest
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') {
    return censusCorpsStatus({ running: false });
  }
  if (process.env.GEV_CENSUS_CORPS === '0') {
    return censusCorpsStatus({ running: false });
  }
  options = { ...options, ...rest };
  if (timer || runInFlight) return censusCorpsStatus({ running: true });
  intervalMs = Math.max(
    60_000,
    Number(requestedInterval) || CENSUS_CORPS_INTERVAL_MS,
  );
  startedAt = new Date().toISOString();
  const schedule = (delay) => {
    timer = setTimeout(
      async () => {
        timer = null;
        if (runInFlight) return;
        runInFlight = runCensusCycle(options)
          .catch(() => {})
          .finally(() => {
            runInFlight = null;
            if (startedAt) schedule(intervalMs);
          });
      },
      Math.max(0, delay),
    );
    timer.unref?.();
  };
  schedule(initialDelayMs);
  return censusCorpsStatus({ running: true });
}

export function stopCensusCorps({ state = readCensusCorpsState() } = {}) {
  if (timer) clearTimeout(timer);
  timer = null;
  startedAt = null;
  runInFlight = null;
  options = {};
  return censusCorpsStatus({ state, running: false });
}

export function censusCorpsRunning() {
  return Boolean(timer || runInFlight);
}

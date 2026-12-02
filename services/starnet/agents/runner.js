import { enrichCompany } from './enrich.js';
import {
  REGISTRIES,
  registryAvailability,
  searchRegistry,
  sleep,
} from './registries.js';
import { openBusinessStore } from './store.js';
import { listBulkSources } from './bulkSources.js';
import {
  ANNUAIRE_DEPARTMENTS,
  CITIES,
  SECTOR_VOCABULARY,
  inferSector,
} from './sectors.js';
import { seedDemoCompanies } from './seed.js';
import { buildCountryUnits } from './countryArmy.js';
import { locateCompany } from './placeIndex.js';
import { exploreCountry } from './countryExplorer.js';
import { listDossiers } from './countryDossiers.js';

/**
 * The two long-running agents and their shared queue.
 *
 * Agent 1 (harvester) walks a durable task list — sector × place × registry —
 * and writes every company it finds. Agent 2 (enricher) takes the queue of
 * stored companies one by one and completes them from public sources. Both are
 * single-flight, resumable (the queue lives in SQLite, not memory) and paced:
 * a cycle does a bounded amount of work so a busy registry cannot turn one
 * slow response into a lost process.
 *
 * The same runner answers the API, so "start", "stop", "status" and "run now"
 * describe the process rather than a hidden timer.
 */

const DEFAULT_SECTORS = Object.freeze([
  'food',
  'hospitality',
  'retail',
  'services',
  'tech',
  'industry',
]);

function taskId(task) {
  return `${task.source}:${task.params?.sector || 'any'}:${task.params?.city || task.params?.query || 'any'}`;
}

/** The unit the loader view shows: one register for one country. */
function loadScope(task) {
  const scope = task.params?.country || (task.source === 'annuaire' ? 'FR' : null);
  return scope ? String(scope).toUpperCase() : 'global';
}

/** Tasks for one sector across the seeded gazetteer, plus keyed registries. */
export function buildHarvestTasks({
  sectors = DEFAULT_SECTORS,
  cities = CITIES,
} = {}) {
  const tasks = [];
  for (const city of cities) {
    for (const sector of sectors) {
      tasks.push({
        id: `osm:${sector}:${city.name}`,
        source: 'osm',
        label: `${sector} · ${city.name}`,
        params: {
          lat: city.lat,
          lon: city.lon,
          radiusKm: city.radiusKm,
          sector,
          city: city.name,
          country: city.country,
        },
        priority: city.country === 'FR' ? 10 : 5,
        nextRunAt: 0,
      });
    }
  }
  // Legal registries run by sector name; they cover places OSM tags do not.
  for (const sector of ['food', 'retail', 'services', 'tech']) {
    const term = SECTOR_VOCABULARY[sector]?.terms?.[0] || sector;
    tasks.push({
      id: `gleif:${sector}:global`,
      source: 'gleif',
      label: `LEI · ${term}`,
      params: { query: term, sector },
      priority: 3,
      nextRunAt: 0,
    });
    tasks.push({
      id: `annuaire:${sector}:fr`,
      source: 'annuaire',
      label: `France · ${term}`,
      params: { query: term, sector },
      priority: 6,
      nextRunAt: 0,
    });
    // The French directory is keyless, paged by department and returns the
    // seat's coordinates, which is the one large source that fills the map with
    // real, located companies without a key.
    for (const department of ANNUAIRE_DEPARTMENTS) {
      tasks.push({
        id: `annuaire:${sector}:${department}`,
        source: 'annuaire',
        label: `France ${department} · ${term}`,
        params: { query: term, sector, department, limit: 25 },
        priority: 8,
        nextRunAt: 0,
      });
    }
  }
  // Bulk legal-entity registers. GLEIF covers ~200 jurisdictions and accepts a
  // country filter with no name; Brreg publishes Norway's whole register. One
  // task per country and per page: the mass is harvested over cycles instead of
  // stopping at the 25 rows a name search returns.
  const countryCodes = new Set(
    buildCountryUnits()
      .map((unit) => unit.country)
      .filter((code) => /^[A-Z]{2}$/.test(String(code))),
  );
  for (const code of countryCodes) {
    tasks.push({
      id: `gleif:bulk:${code}:p1`,
      source: 'gleif',
      label: `GLEIF · ${code}`,
      params: { country: code, page: 1, limit: 200, bulk: true },
      priority: 4,
      nextRunAt: 0,
    });
  }
  tasks.push({
    id: 'brreg:bulk:no:p0',
    source: 'brreg',
    label: 'Brreg · Norvège (registre complet)',
    params: { page: 0, limit: 100, bulk: true },
    priority: 4,
    nextRunAt: 0,
  });
  return tasks;
}

/**
 * @param {{store?: object, autoStart?: boolean}} [options]
 */
export function createBusinessAgents({ store: injectedStore, autoStart } = {}) {
  const store = injectedStore || openBusinessStore();
  const startedAt = Date.now();
  let running = false;
  let timers = [];
  let busyHarvest = false;
  let busyEnrich = false;
  let busyExplore = false;
  // The swarm is agent 2 at a wider pace: when it runs, the sequential enrich
  // cycle stands down instead of competing for the same pending records.
  let enrichPaused = false;
  const state = {
    harvest: {
      cycles: 0,
      // A tick that found nothing due is a state of a healthy queue, not a
      // failure: it is counted apart so the panel can tell "veille" from
      // "jamais lancé".
      idle: 0,
      lastRunAt: null,
      lastError: null,
      lastNote: null,
      found: 0,
      busy: false,
    },
    enrich: {
      cycles: 0,
      lastRunAt: null,
      lastError: null,
      updated: 0,
      busy: false,
    },
    // Level 0 of the ladder: which country was looked at, how many of its
    // jurisdictions were read, and what is still unread. It is a third loop so
    // the country dossiers grow on their own instead of waiting for a click.
    explore: {
      cycles: 0,
      lastRunAt: null,
      country: null,
      visited: 0,
      total: 0,
      lastNote: null,
      lastError: null,
      busy: false,
    },
  };
  // Per-registry circuit breaker: two failures in a row defer that registry's
  // whole queue for six hours instead of costing one attempt per task.
  const failures = new Map();
  const BREAKER_AFTER = 2;
  const BREAKER_BACKOFF_MS = 6 * 3_600_000;
  // Country exploration is paced separately: a pass reads a handful of
  // jurisdictions, and a country that was already read is not revisited before
  // its backoff. That is what keeps a slow or hostile register from turning the
  // loop into a hammer against one host.
  const EXPLORE_INTERVAL_MS =
    Number(process.env.GEV_COUNTRY_EXPLORE_MS) || 20 * 60_000;
  const EXPLORE_LIMIT = Number(process.env.GEV_COUNTRY_EXPLORE_LIMIT) || 8;
  const EXPLORE_REVISIT_MS =
    Number(process.env.GEV_COUNTRY_EXPLORE_REVISIT_MS) || 6 * 3_600_000;
  let exploreCodes = null;

  /** Every two-letter country the army knows, computed once. */
  function exploredCountryCodes() {
    if (!exploreCodes) {
      exploreCodes = [
        ...new Set(
          buildCountryUnits()
            .map((unit) => String(unit.country || '').toUpperCase())
            .filter((code) => /^[A-Z]{2}$/.test(code)),
        ),
      ];
    }
    return exploreCodes;
  }

  // The PostgreSQL store is asynchronous: seeding runs once, and every entry
  // point (a cycle, the status panel) awaits it before touching the queue.
  const ready = (async () => {
    await store.seedTasks(buildHarvestTasks());
    await store.log(
      'seed',
      'info',
      `File de collecte initialisée (${buildHarvestTasks().length} tâches).`,
    );
  })();

  /**
   * One harvest cycle tries a few due tasks in turn. A registry that is down
   * or refusing this host must cost one failed task, not the whole cycle: the
   * next candidate — another place, another registry — still has its chance,
   * and the failure is recorded against the task with a backoff so the queue
   * moves on instead of retrying it every cycle.
   */
  async function runHarvestCycle({ limit = 4, country = null } = {}) {
    await ready;
    if (busyHarvest) return { skipped: true };
    busyHarvest = true;
    state.harvest.busy = true;
    const errors = [];
    let processed = 0;
    let writtenTotal = 0;
    let foundTotal = 0;
    try {
      const candidates = await store.dueTasks(limit, country);
      if (!candidates.length) {
        // Every pending task is deferred (a weekly re-read, a source backoff):
        // record the tick so "dernier passage" is honest instead of looking
        // like a dead agent.
        state.harvest.idle += 1;
        state.harvest.lastRunAt = Date.now();
        state.harvest.lastNote = 'aucune tâche due — file en attente';
        return { skipped: true, reason: 'no-due-task' };
      }
      for (const task of candidates) {
        const registry = REGISTRIES.find((entry) => entry.id === task.source);
        if (registry && !registry.available()) {
          await store.finishTask(task.id, {
            status: 'disabled',
            error: `${registry.keyEnv} absent`,
            nextRunAt: Date.now() + 7 * 86_400_000,
          });
          continue;
        }
        const page = Number(task.params?.page) || 0;
        const maxPages = Number(process.env.GEV_BULK_MAX_PAGES) || 20;
        const scope = loadScope(task);
        const loadId = `${task.source}:${scope}`;
        try {
          // The loader view reads this row while the page is being read.
          await store.startLoad({
            id: loadId,
            source: task.source,
            label: task.label,
            scope,
            page,
            pageSize: Number(task.params?.limit) || null,
          });
          const organization = inferSector(
            task.params?.query || task.label || '',
            task.params?.sector,
          );
          const result = await searchRegistry(task.source, {
            ...task.params,
            sector: task.params?.sector || organization.sector,
            query: task.params?.query || null,
          });
          const companies = [];
          for (const company of result.companies) {
            const merged = {
              ...company,
              sector: company.sector || organization.sector,
              city: company.city || task.params?.city || null,
              country:
                company.country || task.params?.country || null,
              enrichState: 'pending',
            };
            // A register row has no position: place it at its own city, never
            // at the country's capital.
            companies.push(await locateCompany(merged));
          }
          const written = await store.upsertMany(companies);
          const bulk = Boolean(task.params?.bulk);
          // A full page means there is a next one: schedule it so the register
          // is read in depth, not sampled once.
          if (result.nextPage && task.params?.bulk) {
            if (page < maxPages) {
              const pageScope = task.params.country || 'all';
              await store.seedTasks([
                {
                  id: `${task.source}:bulk:${pageScope}:p${result.nextPage.page}`,
                  source: task.source,
                  label: `${task.label} · page ${result.nextPage.page}`,
                  params: { ...task.params, page: result.nextPage.page },
                  priority: task.priority ?? 4,
                  nextRunAt: 0,
                },
              ]);
            }
          }
          await store.finishTask(task.id, {
            // A bulk page is consumed once: the next page is its own task, so
            // the chain advances instead of sleeping for a week.
            status: bulk ? 'disabled' : 'pending',
            found: companies.length,
            nextRunAt: bulk ? 0 : Date.now() + 7 * 86_400_000,
          });
          await store.addLoad(loadId, {
            extracted: companies.length,
            written,
            page,
            // The page counter is derived from these rows, so a page that
            // repeats its predecessor cannot hide behind "page 1".
            pageSize: Number(task.params?.limit) || companies.length || null,
            total: result.total ?? null,
            status: task.params?.bulk
              ? result.nextPage && page < maxPages
                ? 'queued'
                : 'done'
              : 'idle',
          });
          state.harvest.cycles++;
          state.harvest.lastRunAt = Date.now();
          state.harvest.found += written;
          state.harvest.lastError = result.note || null;
          failures.delete(task.source);
          await store.log(
            'harvest',
            'info',
            `${task.label}: ${companies.length} entreprises lues, ${written} enregistrées.`,
          );
          // A cycle drains its small batch instead of stopping at the first
          // success: one register page per cycle would take days for the list.
          processed += 1;
          writtenTotal += written;
          foundTotal += companies.length;
        } catch (error) {
          await store.settleLoad(
            loadId,
            'blocked',
            String(error.message).slice(0, 200),
          );
          errors.push(`${task.source}: ${error.message}`);
          const count = (failures.get(task.source) || 0) + 1;
          failures.set(task.source, count);
          // Une source keyless comme OSM a des requêtes denses qui dépassent
          // le délai alors que le miroir répond. Un échec de requête ne doit
          // pas parquer les 1 578 autres tâches : seul un refus d'accès
          // (401/403/429) est traité comme une panne de la source entière.
          const sourceWide =
            task.source !== 'osm' ||
            [401, 403, 429].includes(Number(error.status));
          const backoff =
            sourceWide && count >= BREAKER_AFTER
              ? BREAKER_BACKOFF_MS
              : 3_600_000;
          await store.finishTask(task.id, {
            status: 'pending',
            error: String(error.message).slice(0, 300),
            nextRunAt: Date.now() + backoff,
          });
          if (sourceWide && count === BREAKER_AFTER) {
            const deferred = await store.deferSource(
              task.source,
              Date.now() + BREAKER_BACKOFF_MS,
            );
            await store.log(
              'harvest',
              'error',
              `${task.source} ne répond pas depuis ${count} tentatives : ${deferred} tâche(s) reportée(s) de 6 h.`,
            );
          }
          await store.log('harvest', 'error', `${task.label}: ${error.message}`);
        }
      }
      state.harvest.cycles++;
      state.harvest.lastRunAt = Date.now();
      state.harvest.lastError = errors.join(' · ').slice(0, 300) || null;
      return { processed, found: foundTotal, written: writtenTotal, errors };
    } finally {
      busyHarvest = false;
      state.harvest.busy = false;
    }
  }

  /**
   * One bounded country-exploration pass.
   *
   * The queue is derived from the dossiers on disk, never from a list typed
   * here: a country without a dossier is new, a country with unread
   * jurisdictions is unfinished, and a country read recently waits for its
   * backoff. The pass explores one country, which is what makes it resumable
   * and polite by construction.
   */
  async function runExploreCycle({ limit = EXPLORE_LIMIT } = {}) {
    await ready;
    if (busyExplore) return { skipped: true };
    busyExplore = true;
    state.explore.busy = true;
    try {
      const now = Date.now();
      const known = new Map(
        listDossiers().map((row) => [row.country, row]),
      );
      const pending = exploredCountryCodes().filter((code) => {
        const dossier = known.get(code);
        if (!dossier) return true;
        // Nothing left unread: the country is done until a new level of the
        // ladder is tried, not re-read for nothing.
        if (!dossier.unknown) return false;
        const readAt = Date.parse(dossier.lastRunAt || '') || 0;
        return now - readAt >= EXPLORE_REVISIT_MS;
      });
      // New countries first, then the one read longest ago.
      pending.sort((left, right) => {
        const a = known.get(left);
        const b = known.get(right);
        if (Boolean(a) !== Boolean(b)) return a ? 1 : -1;
        return (
          (Date.parse(a?.lastRunAt || '') || 0) -
          (Date.parse(b?.lastRunAt || '') || 0)
        );
      });
      const country = pending[0] || null;
      if (!country) {
        state.explore.lastRunAt = now;
        state.explore.lastNote =
          'aucun pays à explorer — tous les dossiers connus sont à jour';
        return { skipped: true, reason: 'no-pending-country' };
      }
      const dossier = await exploreCountry(country, { limit, delayMs: 1500 });
      state.explore.cycles += 1;
      state.explore.lastRunAt = Date.now();
      state.explore.country = country;
      state.explore.visited = dossier.lastVisited || 0;
      state.explore.total = dossier.total || 0;
      state.explore.lastNote = null;
      state.explore.lastError =
        (dossier.lastErrors || [])
          .map((row) => `${row.id}: ${row.reason}`)
          .join(' · ')
          .slice(0, 300) || null;
      await store.log(
        'explore',
        'info',
        `${country}: ${dossier.lastVisited || 0} juridiction(s) lue(s), ` +
          `${dossier.total || 0} au dossier dont ${dossier.counts?.unknown || 0} à explorer.`,
      );
      return {
        country,
        visited: dossier.lastVisited || 0,
        total: dossier.total || 0,
      };
    } catch (error) {
      const message = String(error?.message || error).slice(0, 300);
      state.explore.lastRunAt = Date.now();
      state.explore.lastError = message;
      await store.log('explore', 'error', `Exploration pays: ${message}`);
      return { error: message };
    } finally {
      busyExplore = false;
      state.explore.busy = false;
    }
  }

  async function runEnrichCycle({ limit = 2, country = null } = {}) {
    await ready;
    if (busyEnrich) return { skipped: true };
    if (enrichPaused) return { skipped: true, reason: 'swarm-running' };
    busyEnrich = true;
    state.enrich.busy = true;
    const results = [];
    try {
      const batch = await store.pending(limit, country);
      for (const company of batch) {
        if (company.enrichAttempts >= 3) {
          await store.update(company.id, {
            enrichState: 'blocked',
            enrichError:
              company.enrichError || 'Sources publiques insuffisantes',
          });
          continue;
        }
        try {
          const { patch, notes } = await enrichCompany(company);
          await store.update(company.id, {
            ...patch,
            enrichAttempts: company.enrichAttempts + 1,
            enrichError: notes.length ? notes.join(' · ').slice(0, 600) : null,
          });
          state.enrich.updated++;
          results.push({
            id: company.id,
            name: company.name,
            completeness: patch.completeness,
          });
        } catch (error) {
          await store.update(company.id, {
            enrichAttempts: company.enrichAttempts + 1,
            enrichError: error.message.slice(0, 600),
            enrichState:
              company.enrichAttempts + 1 >= 3 ? 'blocked' : 'pending',
          });
          await store.log('enrich', 'error', `${company.name}: ${error.message}`);
        }
        // Politeness: one company every few seconds, never a burst.
        await sleep(1200);
      }
      state.enrich.cycles++;
      state.enrich.lastRunAt = Date.now();
      state.enrich.lastError = null;
      if (batch.length)
        await store.log('enrich', 'info', `${batch.length} fiche(s) complétée(s).`);
      return { processed: batch.length, results };
    } catch (error) {
      state.enrich.lastError = error.message;
      await store.log('enrich', 'error', `Cycle d’enrichissement: ${error.message}`);
      return { error: error.message };
    } finally {
      busyEnrich = false;
      state.enrich.busy = false;
    }
  }

  function schedule(name, run, intervalMs) {
    let cancelled = false;
    const tick = async () => {
      if (cancelled || !running) return;
      // An exception must not end the loop: one bad task would otherwise stop
      // the whole agent until the next restart, which is exactly what happened
      // to the harvester.
      try {
        await run();
      } catch (error) {
        await store.log(
          name,
          'error',
          `${name}: ${String(error?.message || error).slice(0, 300)}`,
        );
      }
      if (cancelled || !running) return;
      timers.push(setTimeout(tick, intervalMs));
    };
    timers.push(
      setTimeout(
        () => {
          void tick();
        },
        name === 'harvest' ? 1500 : 4000,
      ),
    );
  }

  function start() {
    if (process.env.STARNET_LEGACY_LOOPS !== '1') return status();
    if (running) {
      // Already marked running but no timer left (a cycle that threw): restart
      // the loops instead of returning a status that lies.
      if (!timers.length) {
        schedule('harvest', runHarvestCycle, 20_000);
        schedule('enrich', () => runEnrichCycle(), 8000);
        schedule('explore', () => runExploreCycle(), EXPLORE_INTERVAL_MS);
      }
      return status();
    }
    running = true;
    void ready.then(() => store.log('runner', 'info', 'Agents démarrés.')).catch(() => {});
    schedule('harvest', runHarvestCycle, 20_000);
    schedule('enrich', () => runEnrichCycle(), 8000);
    schedule('explore', () => runExploreCycle(), EXPLORE_INTERVAL_MS);
    return status();
  }

  /** Stand the sequential enricher down while the swarm works the same queue. */
  function pauseEnrichment(paused = true) {
    enrichPaused = Boolean(paused);
    void ready
      .then(() =>
        store.log(
          'runner',
          'info',
          paused
            ? 'Enrichissement séquentiel en pause (meute active).'
            : 'Enrichissement séquentiel repris.',
        ),
      )
      .catch(() => {});
    return status();
  }

  function stop() {
    running = false;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    void ready.then(() => store.log('runner', 'info', 'Agents arrêtés.')).catch(() => {});
    return status();
  }

  /** Queue one targeted harvest, used by the chat's "je cherche…" answers. */
  async function queue({
    sector = 'other',
    city = null,
    source = 'osm',
    at = null,
  } = {}) {
    await ready;
    const params = at
      ? {
          lat: at.lat,
          lon: at.lon,
          radiusKm: 12,
          sector,
          city: at.name || city,
        }
      : city
        ? (() => {
            const match = CITIES.find(
              (entry) =>
                entry.name.toLowerCase() === String(city).toLowerCase(),
            );
            return match
              ? {
                  lat: match.lat,
                  lon: match.lon,
                  radiusKm: match.radiusKm,
                  sector,
                  city: match.name,
                  country: match.country,
                }
              : { query: city, sector };
          })()
        : { query: sector, sector };
    const task = {
      id: taskId({ source, params }),
      source,
      label: `${sector} · ${city || 'cible'}`,
      params,
      priority: 20,
      nextRunAt: 0,
    };
    return await store.seedTasks([task]) > 0 ? task : null;
  }

  let lastStatus = null;
  let statusAt = 0;

  /**
   * The panel reads the status synchronously (its handlers are plain functions),
   * so it gets the last measured snapshot and a background refresh. Nothing is
   * invented: the snapshot is the same measure, one refresh cycle old at most.
   */
  function status() {
    if (Date.now() - statusAt > 1500) {
      statusAt = Date.now();
      void ready
        .then(readStatus)
        .then((value) => {
          lastStatus = value;
        })
        .catch(() => {});
    }
    return (
      lastStatus || {
        running,
        startedAt,
        store: store.path,
        agents: {
          harvest: { ...state.harvest, intervalMs: 20_000 },
          enrich: { ...state.enrich, intervalMs: 8000, paused: enrichPaused },
          explore: {
            ...state.explore,
            intervalMs: EXPLORE_INTERVAL_MS,
            revisitMs: EXPLORE_REVISIT_MS,
            limit: EXPLORE_LIMIT,
            countries: exploredCountryCodes().length,
          },
        },
        queue: [],
        queueDue: 0,
        nextTaskAt: null,
        book: { total: 0, pending: 0, enriched: 0, blocked: 0, located: 0 },
        loads: [],
        bulkSources: listBulkSources(),
        registries: registryAvailability(),
        searchProvider: null,
        demo: 0,
        logs: [],
      }
    );
  }

  async function readStatus() {
    await ready;
    const tasks = await store.taskStats();
    // What the queue will hand the next cycle, and when: a panel that only
    // shows "0 cycles" hides a queue that is simply sleeping.
    const due = await store.query(
      "SELECT COUNT(*) AS n FROM harvest_tasks WHERE status = 'pending' AND next_run_at <= ?",
      [Date.now()],
    );
    const next = await store.query(
      "SELECT MIN(next_run_at) AS at FROM harvest_tasks WHERE status = 'pending' AND next_run_at > 0",
    );
    const total = await store.count();
    const pending = await store.count("WHERE enrich_state = 'pending'");
    const enriched = await store.count("WHERE enrich_state = 'enriched'");
    const blocked = await store.count("WHERE enrich_state = 'blocked'");
    const located = await store.count('WHERE lat IS NOT NULL AND lon IS NOT NULL');
    return {
      running,
      startedAt,
      store: store.path,
      agents: {
        harvest: { ...state.harvest, intervalMs: 20_000 },
        enrich: { ...state.enrich, intervalMs: 8000, paused: enrichPaused },
        explore: {
          ...state.explore,
          intervalMs: EXPLORE_INTERVAL_MS,
          revisitMs: EXPLORE_REVISIT_MS,
          limit: EXPLORE_LIMIT,
          countries: exploredCountryCodes().length,
        },
      },
      queue: tasks,
      queueDue: Number(due?.[0]?.n) || 0,
      nextTaskAt: Number(next?.[0]?.at) || null,
      book: { total, pending, enriched, blocked, located },
      // Loading progress per sample: rows read against the total the source
      // announces, page reached, state — read straight from the local database.
      loads: await store.loads(200),
      // The archives on disk that no agent has imported yet: the panel lists
      // them and can import them without the terminal.
      bulkSources: listBulkSources(),
      registries: registryAvailability(),
      searchProvider: process.env.SERPER_API_KEY
        ? 'serper'
        : process.env.BRAVE_SEARCH_API_KEY
          ? 'brave'
          : process.env.SEARXNG_URL
            ? 'searxng'
            : null,
      demo: await store.count('WHERE demo = 1'),
      logs: await store.logs(30),
    };
  }

  return {
    store,
    start,
    stop,
    status,
    queue,
    runHarvestCycle,
    runEnrichCycle,
    runExploreCycle,
    pauseEnrichment,
    async seedDemo() {
      return await store.upsertMany(seedDemoCompanies());
    },
    /** Seed the demo rows only when the book is genuinely empty. */
    async maybeSeedDemo() {
      await ready;
      if ((await store.count()) > 0) return 0;
      return await store.upsertMany(seedDemoCompanies());
    },
    async close() {
      stop();
      await store.close();
    },
  };
}

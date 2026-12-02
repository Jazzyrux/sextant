import { WORLD_REGISTERS, registerFor, unlockPath } from './worldRegisters.js';

/**
 * Agent 1's first job: find the register before harvesting anything.
 *
 * It walks the world directory one country at a time, and for each one asks the
 * only question that matters for the next step: can this machine actually reach
 * the register today? Three outcomes are recorded, and they are different:
 *
 *  - `reachable`      the open endpoint answered (dataset or API);
 *  - `unreachable`    it did not answer from here — a blocked host, a timeout,
 *                     a firewall; the directory entry stays true, the access
 *                     attempt is what failed;
 *  - `blocked`        no machine access exists by design (search-only, paid,
 *                     fragmented): nothing to probe, a human request is the path.
 *
 * A probe is a `GET`/`HEAD` on the official entry point with a short timeout and
 * no body retention. It never submits a search, never paginates a result list and
 * never touches a paid endpoint — being unreachable is a fact to record, not a
 * reason to hammer.
 */

const OPEN_ACCESS = new Set(['open-bulk', 'open-api']);

export function createRegisterScout({
  store,
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = 8000,
  now = Date.now,
} = {}) {
  let cursor = 0;
  let busy = false;
  let generation = 0;
  const stats = {
    probes: 0,
    reachable: 0,
    unreachable: 0,
    blocked: 0,
    lastRunAt: null,
  };

  /**
   * Probe one country. Returns the recorded state, never throws: the caller is a
   * cycle that must survive an unreachable registry.
   */
  async function probe(country) {
    const register = registerFor(country);
    if (!register)
      return {
        country,
        status: 'unknown',
        note: 'Aucun registre dans l’annuaire.',
      };
    if (!OPEN_ACCESS.has(register.access)) {
      const unlock = unlockPath(country);
      const state = {
        country: register.country,
        register: register.register,
        status: 'blocked',
        httpStatus: null,
        checkedAt: now(),
        note: unlock.action || 'Pas d’accès machine ouvert.',
      };
      store.recordRegisterProbe?.(state);
      return state;
    }
    const target = register.bulk || register.api || register.url;
    let state;
    try {
      const response = await fetchImpl(target, {
        method: 'HEAD',
        redirect: 'follow',
        headers: {
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
          'User-Agent':
            "Sextant register scout (https://github.com/bilawalsidhu/gods-eye-view)",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok || (response.status >= 300 && response.status < 400))
        state = {
          country: register.country,
          register: register.register,
          status: 'reachable',
          httpStatus: response.status,
          checkedAt: now(),
          note: register.key ? `Clé ${register.key} requise à l’appel.` : null,
        };
      else if (response.status === 401 || response.status === 403)
        state = {
          country: register.country,
          register: register.register,
          status: 'blocked',
          httpStatus: response.status,
          checkedAt: now(),
          note: `Accès refusé sans authentification (${register.key || 'clé'}).`,
        };
      else
        state = {
          country: register.country,
          register: register.register,
          status: 'unreachable',
          httpStatus: response.status,
          checkedAt: now(),
          note: `HTTP ${response.status} sur l’entrée officielle.`,
        };
    } catch (error) {
      state = {
        country: register.country,
        register: register.register,
        status: 'unreachable',
        httpStatus: null,
        checkedAt: now(),
        note: `Injoignable depuis cette machine (${error.code || error.message}).`,
      };
    }
    store.recordRegisterProbe?.(state);
    return state;
  }

  /**
   * Probe a few countries, oldest probe first, wrapping around the directory.
   * A cycle is bounded so a slow registry costs one timeout, not the process.
   */
  async function cycle({ limit = 4, countries = null } = {}) {
    if (busy) return { skipped: true, reason: 'busy' };
    busy = true;
    const active = ++generation;
    try {
      const known = new Map(
        (store.registerProbes?.() || []).map((row) => [
          row.country,
          row.checkedAt || 0,
        ]),
      );
      const candidates = (
        countries || WORLD_REGISTERS.map((register) => register.country)
      )
        .slice()
        .sort((left, right) => {
          const ageLeft = known.get(left) || 0;
          const ageRight = known.get(right) || 0;
          return ageLeft - ageRight;
        });
      const batch = [];
      for (
        let index = 0;
        index < Math.max(1, limit) && candidates.length;
        index++
      ) {
        const country = candidates[(cursor + index) % candidates.length];
        batch.push(country);
      }
      cursor = (cursor + batch.length) % Math.max(1, candidates.length);
      const results = [];
      for (const country of batch) {
        const state = await probe(country);
        results.push(state);
        stats.probes += 1;
        if (state.status === 'reachable') stats.reachable += 1;
        else if (state.status === 'blocked') stats.blocked += 1;
        else if (state.status === 'unreachable') stats.unreachable += 1;
      }
      if (active === generation) stats.lastRunAt = now();
      return { probed: results.length, results };
    } finally {
      busy = false;
    }
  }

  function status() {
    return {
      ...stats,
      busy,
      cursor,
      probes: (store.registerProbes?.() || []).slice(0, 200),
    };
  }

  return { probe, cycle, status };
}

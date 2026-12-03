/**
 * Change detection for business datasets.
 *
 * Compares two snapshots of the business store and reports:
 * - new actors (appear in current but not in previous)
 * - closed actors (present in previous but absent in current)
 * - modified actors (changed attributes)
 * - coverage variations (geographic or sectoral shifts)
 */

import { openBusinessStore } from './store.js';

/**
 * Create a snapshot keyed by SIREN for fast comparison.
 * @param {Iterable<Object>} records
 * @returns {Map<string, Object>}
 */
function buildSnapshot(records) {
  const map = new Map();
  for (const r of records) {
    if (r.siren) map.set(r.siren, r);
  }
  return map;
}

/**
 * Compare two snapshots and produce a change report.
 * @param {Map<string, Object>} previous
 * @param {Map<string, Object>} current
 * @returns {{
 *   newActors: Array<Object>,
 *   closedActors: Array<Object>,
 *   modifiedActors: Array<{ siren: string, previous: Object, current: Object, diff: Object }>,
 *   coverage: { previousCount: number, currentCount: number, delta: number }
 * }}
 */
export function detectChanges(previous, current) {
  const newActors = [];
  const closedActors = [];
  const modifiedActors = [];

  for (const [siren, cur] of current) {
    const prev = previous.get(siren);
    if (!prev) {
      newActors.push(cur);
    } else if (hasMeaningfulDiff(prev, cur)) {
      modifiedActors.push({ siren, previous: prev, current: cur, diff: computeDiff(prev, cur) });
    }
  }

  for (const [siren, prev] of previous) {
    if (!current.has(siren)) closedActors.push(prev);
  }

  return {
    newActors,
    closedActors,
    modifiedActors,
    coverage: {
      previousCount: previous.size,
      currentCount: current.size,
      delta: current.size - previous.size,
    },
  };
}

/**
 * Shallow comparison of business-relevant fields.
 */
function hasMeaningfulDiff(a, b) {
  const fields = ['nom', 'enseigne', 'activite', 'adresse', 'codePostal', 'commune', 'latitude', 'longitude', 'etatAdministratif'];
  return fields.some(f => a[f] !== b[f]);
}

/**
 * Compute a simple field-level diff.
 */
function computeDiff(a, b) {
  const diff = {};
  const fields = ['nom', 'enseigne', 'activite', 'adresse', 'codePostal', 'commune', 'latitude', 'longitude', 'etatAdministratif'];
  for (const f of fields) {
    if (a[f] !== b[f]) diff[f] = { from: a[f], to: b[f] };
  }
  return diff;
}

/**
 * High-level helper: load two snapshots from the store and compare.
 * @param {Object} opts
 * @param {string} opts.previousDate - ISO date for previous snapshot (inclusive upper bound)
 * @param {string} opts.currentDate - ISO date for current snapshot (inclusive upper bound)
 * @param {Object} [opts.query={}] - additional store query filters
 * @returns {Promise<ReturnType<detectChanges>>}
 */
export async function detectChangesFromStore({ previousDate, currentDate, query = {} }) {
  const store = await openBusinessStore();
  const previousRecords = store.query({ ...query, dateMax: previousDate });
  const currentRecords = store.query({ ...query, dateMax: currentDate });
  const previousSnap = buildSnapshot(previousRecords);
  const currentSnap = buildSnapshot(currentRecords);
  return detectChanges(previousSnap, currentSnap);
}

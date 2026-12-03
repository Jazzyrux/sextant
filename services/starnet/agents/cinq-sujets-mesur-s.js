/**
 * Five measured subjects per corpus.
 *
 * A subject is not decreed; it is counted, corpus by corpus.
 * This agent discovers and tallies the five canonical subjects
 * present in each corpus, using only local stores — no network
 * at module load time.
 */

import { openBusinessStore } from './store.js';

export const SUBJECT_KEYS = Object.freeze([
  'identity',
  'activity',
  'location',
  'contact',
  'financial',
]);

export const SUBJECT_LABELS = Object.freeze({
  identity: 'Identité légale',
  activity: 'Activité économique',
  location: 'Localisation',
  contact: 'Contact',
  financial: 'Données financières',
});

function emptyCounts() {
  return Object.fromEntries(SUBJECT_KEYS.map(k => [k, 0]));
}

export async function measureCorpus(corpusId) {
  const store = await openBusinessStore(corpusId);
  const counts = emptyCounts();
  let total = 0;

  for await (const record of store.stream()) {
    total++;
    for (const key of SUBJECT_KEYS) {
      if (record[key] != null && record[key] !== '') {
        counts[key]++;
      }
    }
  }

  return {
    corpusId,
    totalRecords: total,
    subjects: counts,
    coverage: Object.fromEntries(
      SUBJECT_KEYS.map(k => [k, total ? counts[k] / total : 0])
    ),
  };
}

export async function measureAllCorpora(corpusIds) {
  const results = [];
  for (const id of corpusIds) {
    results.push(await measureCorpus(id));
  }
  return results;
}

export function aggregateMeasurements(measurements) {
  const aggregated = emptyCounts();
  let grandTotal = 0;

  for (const m of measurements) {
    grandTotal += m.totalRecords;
    for (const key of SUBJECT_KEYS) {
      aggregated[key] += m.subjects[key];
    }
  }

  return {
    totalRecords: grandTotal,
    subjects: aggregated,
    coverage: Object.fromEntries(
      SUBJECT_KEYS.map(k => [k, grandTotal ? aggregated[k] / grandTotal : 0])
    ),
  };
}

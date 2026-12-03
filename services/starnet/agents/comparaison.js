/**
 * Compare two territories on the same measures and sources.
 *
 * The agent receives two territory identifiers and a list of measure keys.
 * It returns a structured comparison using the business store as the
 * underlying data source. No network access occurs at module load time.
 */

import { openBusinessStore } from './store.js';

export async function compareTerritories(territoryA, territoryB, measureKeys, store = openBusinessStore()) {
  if (!territoryA || !territoryB) {
    throw new Error('Both territory identifiers are required');
  }
  if (!Array.isArray(measureKeys) || measureKeys.length === 0) {
    throw new Error('At least one measure key is required');
  }

  const [dataA, dataB] = await Promise.all([
    store.getTerritoryMeasures(territoryA, measureKeys),
    store.getTerritoryMeasures(territoryB, measureKeys),
  ]);

  const measures = measureKeys.map((key) => ({
    key,
    label: key,
    territoryA: dataA[key] ?? null,
    territoryB: dataB[key] ?? null,
    difference: dataA[key] != null && dataB[key] != null
      ? Number(dataA[key]) - Number(dataB[key])
      : null,
    ratio: dataA[key] != null && dataB[key] != null && Number(dataB[key]) !== 0
      ? Number(dataA[key]) / Number(dataB[key])
      : null,
  }));

  return {
    territoryA,
    territoryB,
    measures,
    generatedAt: new Date().toISOString(),
  };
}

export async function listAvailableMeasures(store = openBusinessStore()) {
  return store.listMeasureKeys();
}

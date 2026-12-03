import { describe, it, before } from 'node:test';
import { strictEqual, deepStrictEqual, rejects, ok } from 'node:assert/strict';
import { compareTerritories, listAvailableMeasures } from './comparaison.js';

const createTestStore = (data, measureKeys) => ({
  async getTerritoryMeasures(territory, keys) {
    const territoryData = data[territory] || {};
    const result = {};
    for (const key of keys) {
      if (key in territoryData) result[key] = territoryData[key];
    }
    return result;
  },
  async listMeasureKeys() {
    return measureKeys;
  },
});

describe('comparaison', () => {
  let store;

  before(() => {
    store = createTestStore(
      {
        'territory-A': { population: 1000, area: 50, density: 20 },
        'territory-B': { population: 800, area: 40, density: 20 },
        'territory-C': { population: 1200 },
      },
      ['population', 'area', 'density', 'gdp']
    );
  });

  describe('compareTerritories', () => {
    it('returns structured comparison with difference and ratio', async () => {
      const result = await compareTerritories('territory-A', 'territory-B', ['population', 'area', 'density'], store);

      strictEqual(result.territoryA, 'territory-A');
      strictEqual(result.territoryB, 'territory-B');
      ok(result.generatedAt);

      const pop = result.measures.find(m => m.key === 'population');
      strictEqual(pop.territoryA, 1000);
      strictEqual(pop.territoryB, 800);
      strictEqual(pop.difference, 200);
      strictEqual(pop.ratio, 1.25);

      const area = result.measures.find(m => m.key === 'area');
      strictEqual(area.difference, 10);
      strictEqual(area.ratio, 1.25);

      const density = result.measures.find(m => m.key === 'density');
      strictEqual(density.difference, 0);
      strictEqual(density.ratio, 1);
    });

    it('returns null for missing measures in one territory', async () => {
      const result = await compareTerritories('territory-A', 'territory-C', ['population', 'area'], store);

      const pop = result.measures.find(m => m.key === 'population');
      strictEqual(pop.territoryA, 1000);
      strictEqual(pop.territoryB, 1200);
      strictEqual(pop.difference, -200);

      const area = result.measures.find(m => m.key === 'area');
      strictEqual(area.territoryA, 50);
      strictEqual(area.territoryB, null);
      strictEqual(area.difference, null);
      strictEqual(area.ratio, null);
    });

    it('returns null ratio when territoryB value is zero', async () => {
      const zeroStore = createTestStore(
        { 'territory-A': { value: 10 }, 'territory-B': { value: 0 } },
        ['value']
      );
      const result = await compareTerritories('territory-A', 'territory-B', ['value'], zeroStore);

      const measure = result.measures[0];
      strictEqual(measure.difference, 10);
      strictEqual(measure.ratio, null);
    });

    it('throws when territoryA is missing', async () => {
      await rejects(
        compareTerritories('', 'territory-B', ['population'], store),
        /Both territory identifiers are required/
      );
    });

    it('throws when territoryB is missing', async () => {
      await rejects(
        compareTerritories('territory-A', null, ['population'], store),
        /Both territory identifiers are required/
      );
    });

    it('throws when measureKeys is empty', async () => {
      await rejects(
        compareTerritories('territory-A', 'territory-B', [], store),
        /At least one measure key is required/
      );
    });

    it('throws when measureKeys is not an array', async () => {
      await rejects(
        compareTerritories('territory-A', 'territory-B', 'population', store),
        /At least one measure key is required/
      );
    });
  });

  describe('listAvailableMeasures', () => {
    it('returns measure keys from store', async () => {
      const keys = await listAvailableMeasures(store);
      deepStrictEqual(keys, ['population', 'area', 'density', 'gdp']);
    });
  });
});

import { describe, it } from 'node:test';
import { strictEqual, deepStrictEqual, rejects, doesNotThrow } from 'node:assert/strict';
import {
  NO_SPECIAL_COUNTRIES,
  SPECIAL_COUNTRY_OVERRIDES,
  isSpecialCountry,
  assertNoSpecialCountry,
  default as defaultExport,
} from './aucun-pays-sp-cial.js';

describe('aucun-pays-special policy', () => {
  it('exports NO_SPECIAL_COUNTRIES with enabled true and description', () => {
    deepStrictEqual(NO_SPECIAL_COUNTRIES, {
      enabled: true,
      description: 'All countries share the same acquisition pipeline; no country-specific UI or logic.',
    });
    // Ensure frozen
    strictEqual(Object.isFrozen(NO_SPECIAL_COUNTRIES), true);
  });

  it('exports SPECIAL_COUNTRY_OVERRIDES as empty frozen object', () => {
    deepStrictEqual(SPECIAL_COUNTRY_OVERRIDES, {});
    strictEqual(Object.isFrozen(SPECIAL_COUNTRY_OVERRIDES), true);
  });

  it('isSpecialCountry returns false for any country code', () => {
    strictEqual(isSpecialCountry('FR'), false);
    strictEqual(isSpecialCountry('US'), false);
    strictEqual(isSpecialCountry('XX'), false);
    strictEqual(isSpecialCountry(''), false);
  });

  it('assertNoSpecialCountry does not throw for any country code', () => {
    doesNotThrow(() => assertNoSpecialCountry('FR'));
    doesNotThrow(() => assertNoSpecialCountry('US'));
    doesNotThrow(() => assertNoSpecialCountry('XX'));
  });

  it('default export aggregates all named exports', () => {
    strictEqual(defaultExport.NO_SPECIAL_COUNTRIES, NO_SPECIAL_COUNTRIES);
    strictEqual(defaultExport.SPECIAL_COUNTRY_OVERRIDES, SPECIAL_COUNTRY_OVERRIDES);
    strictEqual(defaultExport.isSpecialCountry, isSpecialCountry);
    strictEqual(defaultExport.assertNoSpecialCountry, assertNoSpecialCountry);
    strictEqual(Object.isFrozen(defaultExport), true);
  });
});

/**
 * No-special-country policy for the acquisition agents.
 *
 * Every country is a single line in the registry: no dedicated button,
 * no dedicated counter, no dedicated code branch. France is a line like
 * any other. This module exports the policy constants and a tiny helper
 * used by the orchestrator to enforce the rule at runtime.
 */

export const NO_SPECIAL_COUNTRIES = Object.freeze({
  enabled: true,
  description:
    'All countries share the same acquisition pipeline; no country-specific UI or logic.',
});

export const SPECIAL_COUNTRY_OVERRIDES = Object.freeze({});

export function isSpecialCountry(_countryCode) {
  return false;
}

export function assertNoSpecialCountry(countryCode) {
  if (isSpecialCountry(countryCode)) {
    throw new Error(`Special-country branch detected for ${countryCode}`);
  }
}

export default Object.freeze({
  NO_SPECIAL_COUNTRIES,
  SPECIAL_COUNTRY_OVERRIDES,
  isSpecialCountry,
  assertNoSpecialCountry,
});

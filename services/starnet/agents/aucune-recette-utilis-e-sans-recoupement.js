/**
 * Recipe cross-validation: a recipe learned from a single specimen
 * cannot fulfill a legal identity until replayed on a second company.
 */

const recipes = new Map();

/**
 * @param {string} recipeId
 * @param {string} companyId
 * @returns {{ recipeId: string, specimens: Set<string>, validated: boolean }}
 */
export function addSpecimen(recipeId, companyId) {
  let rec = recipes.get(recipeId);
  if (!rec) {
    rec = { recipeId, specimens: new Set(), validated: false };
    recipes.set(recipeId, rec);
  }
  rec.specimens.add(companyId);
  rec.validated = rec.specimens.size >= 2;
  return { recipeId: rec.recipeId, specimens: rec.specimens, validated: rec.validated };
}

/**
 * @param {string} recipeId
 * @returns {{ recipeId: string, specimens: Set<string>, validated: boolean } | undefined}
 */
export function getRecipe(recipeId) {
  const rec = recipes.get(recipeId);
  if (!rec) return undefined;
  return { recipeId: rec.recipeId, specimens: rec.specimens, validated: rec.validated };
}

/**
 * @param {string} recipeId
 * @returns {boolean}
 */
export function isValidated(recipeId) {
  const rec = recipes.get(recipeId);
  return rec?.validated ?? false;
}

/**
 * @param {string} recipeId
 * @returns {number}
 */
export function specimenCount(recipeId) {
  const rec = recipes.get(recipeId);
  return rec?.specimens.size ?? 0;
}

/**
 * Reset all recipes (for testing).
 */
export function reset() {
  recipes.clear();
}

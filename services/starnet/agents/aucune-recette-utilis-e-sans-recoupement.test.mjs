import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSpecimen,
  getRecipe,
  isValidated,
  specimenCount,
  reset
} from './aucune-recette-utilis-e-sans-recoupement.js';

describe('aucune-recette-sans-recoupement', () => {
  beforeEach(() => {
    reset();
  });

  it('a recipe with one specimen is not validated', () => {
    const result = addSpecimen('recipe-1', 'company-A');
    assert.equal(result.validated, false);
    assert.equal(result.specimens.size, 1);
    assert.equal(isValidated('recipe-1'), false);
    assert.equal(specimenCount('recipe-1'), 1);
  });

  it('a recipe becomes validated after a second distinct company', () => {
    addSpecimen('recipe-1', 'company-A');
    const result = addSpecimen('recipe-1', 'company-B');
    assert.equal(result.validated, true);
    assert.equal(result.specimens.size, 2);
    assert.equal(isValidated('recipe-1'), true);
    assert.equal(specimenCount('recipe-1'), 2);
  });

  it('adding the same company twice does not validate', () => {
    addSpecimen('recipe-1', 'company-A');
    const result = addSpecimen('recipe-1', 'company-A');
    assert.equal(result.validated, false);
    assert.equal(result.specimens.size, 1);
    assert.equal(isValidated('recipe-1'), false);
  });

  it('getRecipe returns the current state', () => {
    addSpecimen('recipe-1', 'company-A');
    const recipe = getRecipe('recipe-1');
    assert.ok(recipe);
    assert.equal(recipe.recipeId, 'recipe-1');
    assert.equal(recipe.specimens.size, 1);
    assert.equal(recipe.validated, false);
  });

  it('getRecipe returns undefined for unknown recipe', () => {
    const recipe = getRecipe('unknown');
    assert.equal(recipe, undefined);
  });

  it('isValidated returns false for unknown recipe', () => {
    assert.equal(isValidated('unknown'), false);
  });

  it('specimenCount returns 0 for unknown recipe', () => {
    assert.equal(specimenCount('unknown'), 0);
  });

  it('reset clears all recipes', () => {
    addSpecimen('recipe-1', 'company-A');
    addSpecimen('recipe-1', 'company-B');
    reset();
    assert.equal(isValidated('recipe-1'), false);
    assert.equal(specimenCount('recipe-1'), 0);
    assert.equal(getRecipe('recipe-1'), undefined);
  });
});

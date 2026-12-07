import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as models from './modeles-entraines.js';

describe('modeles-entraines', () => {
  it('exports MODEL_NAMES with required models', () => {
    assert.ok(Array.isArray(models.MODEL_NAMES));
    assert.deepEqual(models.MODEL_NAMES, ['secteur', 'specialistes']);
  });

  it('exports hasModel function', () => {
    assert.equal(typeof models.hasModel, 'function');
  });

  it('exports verifyModels function', () => {
    assert.equal(typeof models.verifyModels, 'function');
  });

  it('exports getModelPath function', () => {
    assert.equal(typeof models.getModelPath, 'function');
  });

  it('hasModel returns false for unknown model name', () => {
    assert.equal(models.hasModel('inconnu'), false);
  });

  it('hasModel returns boolean for known model names', () => {
    for (const name of models.MODEL_NAMES) {
      const result = models.hasModel(name);
      assert.equal(typeof result, 'boolean');
    }
  });

  it('verifyModels returns object with ok and missing', () => {
    const result = models.verifyModels();
    assert.ok(result && typeof result === 'object');
    assert.equal(typeof result.ok, 'boolean');
    assert.ok(Array.isArray(result.missing));
  });

  it('verifyModels missing contains only names from MODEL_NAMES', () => {
    const result = models.verifyModels();
    for (const name of result.missing) {
      assert.ok(models.MODEL_NAMES.includes(name));
    }
  });

  it('getModelPath returns string for known model names', () => {
    for (const name of models.MODEL_NAMES) {
      const path = models.getModelPath(name);
      assert.equal(typeof path, 'string');
      assert.ok(path.length > 0);
    }
  });

  it('getModelPath returns path ending with model name', () => {
    for (const name of models.MODEL_NAMES) {
      const path = models.getModelPath(name);
      assert.ok(path.endsWith(`${name}.model`));
    }
  });
});

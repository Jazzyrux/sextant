/**
 * Trained models registry for Sextant agents.
 *
 * The project requires at least two trained readers: a sector classifier and a
 * specialists classifier. This module verifies their presence on disk so that
 * agents can fail fast with a clear message instead of crashing at inference
 * time.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const MODEL_NAMES = Object.freeze([
  'secteur',
  'specialistes',
]);

const MODEL_DIR = '.gev/models';

function modelPath(name) {
  return resolve(process.env.GEV_MODEL_DIR || MODEL_DIR, `${name}.model`);
}

/**
 * Check whether a trained model file exists.
 *
 * @param {string} name - Model name, one of MODEL_NAMES.
 * @returns {boolean} True if the model file exists.
 */
export function hasModel(name) {
  if (!MODEL_NAMES.includes(name)) {
    return false;
  }
  return existsSync(modelPath(name));
}

/**
 * Verify that all required trained models are present.
 *
 * @returns {{ ok: boolean; missing: string[] }} Result with missing model names.
 */
export function verifyModels() {
  const missing = MODEL_NAMES.filter((name) => !hasModel(name));
  return { ok: missing.length === 0, missing };
}

/**
 * Get the absolute path to a model file (exists or not).
 *
 * @param {string} name - Model name.
 * @returns {string} Absolute path.
 */
export function getModelPath(name) {
  return modelPath(name);
}

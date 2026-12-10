/**
 * One JSON model artifact, read once and forgettable.
 *
 * The sector fallback and the specialist detectors load their artifact the same
 * way: read the file on first use, keep it for the process, and return `null`
 * when the file is missing or unreadable. A model that was never trained is a
 * normal state, not an error, so both answer `null` instead of throwing.
 *
 * Only the artifact path and the environment variable that overrides it differ,
 * so each module passes its own source and keeps its own cache: resetting the
 * sector model must not forget the specialist one.
 */

import { existsSync, readFileSync } from 'node:fs';

/**
 * Build a loader for one artifact.
 *
 * `source()` is called at load time, not at import time, so an environment
 * variable set by a test after the module is imported still applies.
 */
export function modelArtifactLoader(source) {
  let cached = null;

  function load(path = source()) {
    if (cached) return cached;
    const file = path instanceof URL ? path : new URL(`file://${path}`);
    if (!existsSync(file)) return null;
    try {
      cached = JSON.parse(readFileSync(file, 'utf8'));
      return cached;
    } catch {
      return null;
    }
  }

  function reset() {
    cached = null;
  }

  return { load, reset };
}

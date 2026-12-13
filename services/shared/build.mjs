/**
 * Identity of a running service: package version and build date.
 *
 * A container has no git history, so the build writes `build-info.json` at the
 * image root (see the Dockerfiles). At runtime an environment variable wins,
 * because a platform may inject the commit itself (`RAILWAY_GIT_COMMIT_SHA`,
 * `GIT_SHA`, `BUILD_DATE`).
 *
 * Nothing here invents a date. When no build wrote the file and no variable
 * says otherwise, `builtAt` is `null` and `source` says why: `/health` must not
 * claim a build it cannot prove.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** `name` and `version` from the root package.json. */
export function packageIdentity(root = REPO_ROOT) {
  const pkg = readJson(path.join(root, 'package.json'));
  return {
    name: typeof pkg?.name === 'string' ? pkg.name : 'sextant',
    version: typeof pkg?.version === 'string' ? pkg.version : 'inconnue',
  };
}

/** Date and commit of the image, with the source of each value. */
export function buildIdentity(root = REPO_ROOT) {
  const baked = readJson(path.join(root, 'build-info.json')) ?? {};
  const builtAtEnv = String(process.env.BUILD_DATE || '').trim();
  const commitEnv = String(
    process.env.GIT_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || '',
  ).trim();
  const bakedAt = typeof baked.builtAt === 'string' ? baked.builtAt : null;
  const bakedCommit = typeof baked.commit === 'string' ? baked.commit : null;
  return {
    builtAt: builtAtEnv || bakedAt,
    commit: commitEnv || bakedCommit,
    source: builtAtEnv
      ? 'environment'
      : bakedAt
        ? 'build-info.json'
        : 'aucune',
  };
}

/**
 * The body `GET /health` returns: `ok`, the service name, the package version
 * and the build date, then whatever the service adds.
 */
export function serviceHealth(service, { root = REPO_ROOT, extra = {} } = {}) {
  const pkg = packageIdentity(root);
  return {
    ok: true,
    service,
    package: pkg.name,
    version: pkg.version,
    build: buildIdentity(root),
    ...extra,
  };
}

/**
 * Couche 1 — lire l'identité du commit déployé. Aucune décision.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { ROOT } from '../config.mjs';

/**
 * 7-character commit id of the running image, or `unknown`.
 *
 * The Dockerfile defaults `GIT_SHA` to the literal `unknown`, so that value
 * must not shadow the platform's own commit (Render sets RENDER_GIT_COMMIT).
 */
export function deployedCommit() {
  const explicit = [
    process.env.GIT_SHA,
    process.env.SOURCE_COMMIT,
    process.env.RENDER_GIT_COMMIT,
    process.env.FLY_MACHINE_VERSION,
  ]
    .map((value) => String(value || '').trim())
    .find((value) => value && value !== 'unknown');
  if (explicit) return explicit.slice(0, 7);
  // A plain checkout run outside Docker: read the ref the branch points at.
  // `.git` is a directory in a clone and a `gitdir:` pointer in a worktree.
  try {
    let gitDir = path.join(ROOT, '.git');
    // A linked worktree keeps its refs in the main repository: `commondir`
    // names that directory. Its own `HEAD` stays in the worktree gitdir.
    let refsDir = gitDir;
    try {
      const dotGit = readFileSync(gitDir, 'utf8');
      if (dotGit.startsWith('gitdir: ')) {
        gitDir = path.resolve(ROOT, dotGit.slice(8).trim());
        refsDir = gitDir;
      }
    } catch {
      // `.git` is a directory: gitDir already points at it.
    }
    try {
      const common = readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim();
      if (common) refsDir = path.resolve(gitDir, common);
    } catch {
      // A plain clone has no `commondir`.
    }
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (head.startsWith('ref: ')) {
      const ref = readFileSync(path.join(refsDir, head.slice(5)), 'utf8').trim();
      return ref.slice(0, 7);
    }
    return head.slice(0, 7);
  } catch {
    return 'unknown';
  }
}

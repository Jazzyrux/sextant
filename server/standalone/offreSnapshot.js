import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Write the offer snapshot before Vite copies `public/`.
 *
 * A published site has no server: `/api/billing/plans` answers the page
 * itself, and the OFFRE panel stayed empty. The plan table needs no network —
 * it is `server/billing/plans.js` — so the build writes
 * `public/data/offre.json` from it, and Vite copies it into `dist/` like the
 * layer and catalogue snapshots.
 *
 * The dev server keeps its route: this writes only for a build.
 */
export function offreSnapshotPlugin() {
  let written = false;
  return {
    name: 'offre-snapshot',
    configResolved(config) {
      if (written || config.command !== 'build') return;
      written = true;
      execFileSync(process.execPath, ['scripts/export-offre-snapshot.mjs'], {
        cwd: root,
        stdio: 'inherit',
      });
    },
  };
}

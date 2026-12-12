import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Write the catalogue snapshot before Vite copies `public/`.
 *
 * A published site has no server: `/api/world/catalogue` answers the page
 * itself, and the MONDE EN DIRECT panel would show a parser error. The
 * catalogue needs no network — it comes from the local registry — so the build
 * writes `public/data/catalogue.json` through the same route handler
 * (`scripts/build-layer-snapshots.mjs --catalogue-seul`), and Vite copies it
 * into `dist/` like the layer snapshots.
 *
 * The dev server keeps its route: this writes only for a build.
 */
export function worldCatalogueSnapshotPlugin() {
  let written = false;
  return {
    name: 'world-catalogue-snapshot',
    configResolved(config) {
      if (written || config.command !== 'build') return;
      written = true;
      execFileSync(
        process.execPath,
        ['scripts/build-layer-snapshots.mjs', '--catalogue-seul'],
        { cwd: root, stdio: 'inherit' },
      );
    },
  };
}

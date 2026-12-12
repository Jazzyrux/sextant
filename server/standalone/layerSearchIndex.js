import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Write the layer search index at the end of a build.
 *
 * The index is built from the repository (live layers, atlas sources,
 * qualification fiches and the thirteen language catalogs), never fetched:
 * it is written into the published directory and never versioned.
 */
export function layerSearchIndexPlugin() {
  let config = null;
  return {
    name: 'layer-search-index',
    configResolved(resolved) {
      config = resolved;
    },
    closeBundle() {
      if (!config || config.command !== 'build') return;
      const out = resolve(config.root, config.build.outDir, 'data/layers-search.json');
      execFileSync(
        process.execPath,
        ['scripts/build-layer-search-index.mjs', '--out', out],
        { cwd: root, stdio: 'inherit' },
      );
    },
  };
}

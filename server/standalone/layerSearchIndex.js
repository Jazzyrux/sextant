import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ROUTE = '/data/layers-search.json';

/**
 * Write the layer search index at the end of a build, and serve it in dev.
 *
 * The index is built from the repository (live layers, atlas sources,
 * qualification fiches and the thirteen language catalogs), never fetched:
 * it is written into the published directory and never versioned. The dev
 * server has no `dist/`, so it answers the same file path from memory.
 */
export function layerSearchIndexPlugin() {
  let config = null;
  return {
    name: 'layer-search-index',
    configResolved(resolved) {
      config = resolved;
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = String(request.url || '').split('?')[0];
        if (path !== ROUTE) {
          next();
          return;
        }
        try {
          const { buildLayerSearchIndexFile } = await import(
            '../../services/search/buildLayerSearchIndex.mjs'
          );
          const { text } = await buildLayerSearchIndexFile(null);
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.setHeader('Cache-Control', 'no-cache');
          response.end(text);
        } catch (error) {
          response.statusCode = 500;
          response.end(JSON.stringify({ ok: false, reason: String(error?.message || error) }));
        }
      });
    },
    closeBundle() {
      if (!config || config.command !== 'build') return;
      const out = resolve(config.root, config.build.outDir, 'data/layers-search.json');
      execFileSync(
        process.execPath,
        ['scripts/build-layer-search-index.mjs', '--out', out],
        { cwd: root, stdio: 'inherit' },
      );
      // A build that wrote nothing would leave the page without a search: say it.
      readFileSync(out, 'utf8');
    },
  };
}

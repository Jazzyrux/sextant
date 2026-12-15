// One configuration, loaded once, for every agent.
//
// `aiConfig()` is the only place a model provider is chosen: the chat, the AI
// enrichment and the programmer all read it. What was missing is that nothing
// loaded `.env`, so every one of them reported "no key" on a project whose
// keys sat in that file. Vite loads this config before any plugin, for `vite`
// and for `vite preview` — which is what `npm run dev` and the watchdog's
// `npm run serve` both start. The load must therefore happen here, not in one
// agent (and not only in the supervisor).
try {
  process.loadEnvFile?.('.env');
} catch {
  // No `.env` is a valid configuration: keys may come from the environment.
}

import { atlasPlugin } from './scripts/atlas-http.mjs';
import standalone from './server/standalone/vite.config.js';
import { worldCatalogueSnapshotPlugin } from './server/standalone/worldCatalogueSnapshot.js';
import { offreSnapshotPlugin } from './server/standalone/offreSnapshot.js';
import { agentOpsSnapshotPlugin } from './server/standalone/agentOpsSnapshot.js';
import { layerSearchIndexPlugin } from './server/standalone/layerSearchIndex.js';
import { cadastreAssetsPlugin } from './server/standalone/cadastreAssets.js';

// The standalone configuration keeps the plugin order its tests pin. A
// snapshot is a build step: it writes a file and mounts no middleware, so the
// three of them go after every plugin, and only for a build.
export default function rootConfig(env, options) {
  const config = standalone(env, options);
  const plugins = [...(config.plugins || [])];
  // Les morceaux du cadastre viennent d'une Release GitHub, sans CORS : le
  // serveur du site les relaie sous /api/cadastre/asset, même origine. Le
  // relais se pose avant le refus des routes /api inconnues.
  const refusApi = plugins.findIndex((plugin) => plugin?.name === 'api-not-found');
  plugins.splice(refusApi >= 0 ? refusApi : plugins.length, 0, atlasPlugin(), cadastreAssetsPlugin());
  if (env?.command === 'build') {
    plugins.push(
      worldCatalogueSnapshotPlugin(),
      offreSnapshotPlugin(),
      agentOpsSnapshotPlugin(),
    );
  }
  // L'index de recherche se pose après les relevés, et sert aussi le serveur
  // de développement : c'est le même générateur.
  plugins.push(layerSearchIndexPlugin());
  return { ...config, plugins };
}

// Preserve existing test and tooling imports while provider modules are split.
export * from './server/providers/local.js';

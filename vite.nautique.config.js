// The W01 nautical page, built as its own entry so the globe build stays
// byte-for-byte the default one. `npm run build` runs the globe build first,
// then this one with `emptyOutDir: false`: both pages share `dist/`, and
// `services/web/server.mjs` serves both.
//
// Do not merge this input into `build/vite.js`: a second Rollup input changes
// the globe's chunk names and its index.html, which the front guarantees
// measure.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { standaloneConfig } from './server/standalone/vite.config.js';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig((environment) => {
  const config = standaloneConfig(environment);
  return {
    ...config,
    build: {
      ...config.build,
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: { input: `${root.replace(/\/$/, '')}/nautique.html` },
    },
  };
});

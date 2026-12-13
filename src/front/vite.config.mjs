// The React + Tailwind + shadcn/ui front.
//
// This file sits next to the front's `package.json`, so `@vitejs/plugin-react`
// and `@tailwindcss/vite` resolve from `src/front/node_modules`. That keeps the
// root `package-lock.json` — and therefore `npm ci`, the Docker image and the
// globe — untouched.
//
// `statut/index.html` is the Multi-Page input for `dist/statut/index.html`,
// which is the URL the published site answers.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

export default defineConfig({
  root: repo,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': `${repo}/src/front`,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        nautique: `${repo}/nautique.html`,
        statut: `${repo}/statut/index.html`,
        sources: `${repo}/sources/index.html`,
        rendus: `${repo}/rendus/index.html`,
      },
      output: {
        // Une page ne charge pas 4 Mo d'un bloc : chaque paquet de dépendances
        // part dans son propre fichier, et le code de la page reste seul dans
        // le sien. Un paquet reste sous 600 ko, sauf une dépendance qui pèse
        // plus à elle seule — elle est alors nommée par ce test-là.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const found = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id);
          if (!found) return undefined;
          return `vendor-${found[1].replace('@', '').replace('/', '-')}`;
        },
      },
    },
  },
});

// Keep historical deep links as static redirects. ATLAS is built at the root.
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pages = ['nautique.html', 'statut/index.html', 'sources/index.html', 'rendus/index.html'];
export default {
  root,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: { input: pages.map(page => root + page) },
  },
};

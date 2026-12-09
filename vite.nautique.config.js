// The React + Tailwind + shadcn/ui front: `/nautique.html` and `/statut/`.
//
// The real configuration lives in `src/front/vite.config.mjs`, next to the
// front's own `package.json`: its plugins resolve from `src/front/node_modules`
// and the root lockfile of the globe stays exactly what `main` already had.
//
// The globe entry is not built here. `npm run build` runs the default Vite
// build first, so `dist/index.html` and both `dist/assets/index-*.js` chunks
// keep their bytes; this second build only adds pages under their own names.
export { default } from './src/front/vite.config.mjs';

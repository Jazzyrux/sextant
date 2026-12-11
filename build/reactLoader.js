// Node can import the React front's TypeScript modules, so a unit test can
// mount a page that carries a React island.
//
// Two hooks, nothing else: `@/` resolves to `src/front/` (the alias the Vite
// config declares), and `.ts`/`.tsx` load through esbuild with the automatic
// JSX runtime. Stylesheets are already handled by the Vue loader.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transformSync } from 'esbuild';

const FRONT = fileURLToPath(new URL('../src/front/', import.meta.url));
const CANDIDATES = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'];

/** Resolve the front's `@/` alias, then leave every other specifier alone. */
export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const base = path.join(FRONT, specifier.slice(2));
    for (const suffix of CANDIDATES) {
      const candidate = `${base}${suffix}`;
      if (existsSync(candidate) && !candidate.endsWith('/'))
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

/** Compile a TypeScript module for Node; every other URL goes to the next hook. */
export function load(url, context, nextLoad) {
  const pathname = new URL(url).pathname;
  if (!pathname.endsWith('.ts') && !pathname.endsWith('.tsx'))
    return nextLoad(url, context);
  const source = readFileSync(fileURLToPath(url), 'utf8');
  const { code } = transformSync(source, {
    loader: pathname.endsWith('.tsx') ? 'tsx' : 'ts',
    format: 'esm',
    jsx: 'automatic',
    target: 'node24',
    sourcemap: 'inline',
    sourcefile: pathname,
  });
  return { format: 'module', source: code, shortCircuit: true };
}

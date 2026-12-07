/** Resolve the actual ordered local CSS imports used by the application entry. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export function readStylesheet(file, ancestors = new Set()) {
  const resolved = path.resolve(
    file instanceof URL ? fileURLToPath(file) : file,
  );
  if (ancestors.has(resolved)) throw new Error('Circular stylesheet import');
  const next = new Set(ancestors).add(resolved);
  // The entry declares cascade layers, so an import may carry a `layer(...)`
  // (and optionally `supports(...)`) qualifier: `@import './x.css' layer(base);`.
  // The qualifier changes which layer wins, never the order the rules appear in,
  // so the resolver drops it and inlines the sheet where the import was.
  return readFileSync(resolved, 'utf8').replace(
    /@import\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?\s*(?:layer\([^)]*\))?\s*(?:supports\([^)]*\))?;?\s*/g,
    (_, imported) =>
      readStylesheet(path.resolve(path.dirname(resolved), imported), next),
  );
}

/**
 * Layer 1 — write a locale catalogue back to disk. No decision.
 */
import { writeFileSync } from 'node:fs';

import { catalogPath } from './io.mjs';

export function writeCatalog(locale, catalog) {
  writeFileSync(catalogPath(locale), `${JSON.stringify(catalog, null, 2)}\n`);
}

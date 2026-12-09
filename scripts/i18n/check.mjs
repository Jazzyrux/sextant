/**
 * Layer 3 — the check use case. It decides a verdict per locale and, when
 * asked, prunes through the repository. It prints nothing.
 */
import { readCatalog, shippedLocales } from './io.mjs';
import { writeCatalog } from './prune.mjs';
import { checkCatalog } from './rules.mjs';

export function checkAll({ messages, prune = false }) {
  const locales = [];
  let failed = false;
  for (const locale of shippedLocales()) {
    let catalog = readCatalog(locale);
    const { missing, stale, errors } = checkCatalog(locale, catalog, messages);
    let pruned = 0;
    if (prune && stale.length) {
      catalog = Object.fromEntries(
        Object.entries(catalog).filter(([text]) => messages.has(text)),
      );
      writeCatalog(locale, catalog);
      pruned = stale.length;
    } else if (stale.length) {
      failed = true;
    }
    if (missing.length) failed = true;
    if (errors.length) failed = true;
    locales.push({ locale, missing, stale, errors, pruned });
  }
  return { messages, locales, failed };
}

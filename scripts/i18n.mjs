// Keeps the locale catalogs in step with the code — façade.
//
//   npm run i18n                     check every catalog and find unmarked UI text
//   npm run i18n -- --prune          also drop entries the code no longer uses
//   npm run i18n -- --missing ru     print what ru lacks, as JSON to translate
//
// A translation left as the English fails unless src/i18n/same-as-english.json
// lists it.
//
// Messages are the English literals passed to t(), tn() and msg() in src/,
// plus the markup opted in with data-i18n* in index.html and the Vue views.
// It also lists UI text that is not marked at all (see findUnmarked).
//
// Layers live under `scripts/i18n/`: io (1), text and scan-script and
// scan-markup (2), extract and rules (3), cli (4). This file re-exports the
// public surface and runs the CLI only when it is the entry point.
import { fileURLToPath } from 'node:url';

export { extractMessages, findUnmarked, markedTemplate } from './i18n/extract.mjs';
export {
  catalogPath,
  LOCALES_DIR,
  readCatalog,
  readSameAsEnglish,
  SAME_AS_ENGLISH,
  shippedLocales,
} from './i18n/io.mjs';
export { checkCatalog, missingTemplate } from './i18n/rules.mjs';
export { unmarkedMarkup } from './i18n/scan-markup.mjs';
export { unmarkedScript } from './i18n/scan-script.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { main } = await import('./i18n/cli.mjs');
  process.exitCode = main(process.argv.slice(2));
}

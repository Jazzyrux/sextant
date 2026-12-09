/**
 * Layer 5 — the i18n facade: read argv, call the use case, print, return code.
 */
import { checkAll } from './check.mjs';
import { extractMessages, findUnmarked } from './extract.mjs';
import { readCatalog } from './io.mjs';
import { printReport, printUnmarked } from './report.mjs';
import { missingTemplate } from './rules.mjs';

export function main(args) {
  const messages = extractMessages();
  const missingFor = args.includes('--missing')
    ? args[args.indexOf('--missing') + 1]
    : null;
  if (missingFor) {
    const out = missingTemplate(missingFor, readCatalog(missingFor), messages);
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }
  const result = checkAll({ messages, prune: args.includes('--prune') });
  printReport(result);
  const unmarked = findUnmarked();
  printUnmarked(unmarked);
  return result.failed || unmarked.length ? 1 : 0;
}

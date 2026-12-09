/**
 * Layer 4 — the terminal report. It prints the verdict, it decides nothing.
 */

export function printReport(result) {
  for (const { locale, missing, stale, errors, pruned } of result.locales) {
    if (pruned) {
      console.log(`${locale}: pruned ${pruned} unused entries`);
    } else if (stale.length) {
      console.log(
        `${locale}: ${stale.length} entries the code no longer uses (npm run i18n -- --prune):`,
      );
      for (const text of stale) console.log(`  ${JSON.stringify(text)}`);
    }
    if (missing.length) {
      console.log(
        `${locale}: ${missing.length} missing (npm run i18n -- --missing ${locale}):`,
      );
      for (const text of missing)
        console.log(`  ${JSON.stringify(text)}  ${result.messages.get(text).where}`);
    }
    for (const error of errors) {
      console.log(`${locale}: ${error}`);
    }
    if (!missing.length && !stale.length && !errors.length) {
      console.log(`${locale}: ${result.messages.size} messages, complete`);
    }
  }
}

export function printUnmarked(unmarked) {
  if (!unmarked.length) return;
  console.log(
    `${unmarked.length} UI strings not marked for translation (see docs/I18N.md):`,
  );
  for (const { where, text } of unmarked)
    console.log(`  ${where}  ${JSON.stringify(text)}`);
}

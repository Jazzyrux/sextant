/**
 * Layer 3 — the catalogue rules.
 *
 * Compares one catalogue with the extracted messages and builds the template
 * `--missing` prints. The same-as-English exception is read from layer 1.
 */
import { readSameAsEnglish } from './io.mjs';
import {
  blank,
  englishOf,
  hasLetters,
  placeholders,
  STILL_ENGLISH,
} from './text.mjs';

/**
 * Compare one catalog with the extracted messages.
 * @param {Set<string>} [sameAsEnglish] Messages allowed to read as English.
 * @returns {{missing: string[], stale: string[], errors: string[]}}
 */
export function checkCatalog(
  locale,
  catalog,
  messages,
  sameAsEnglish = readSameAsEnglish(locale),
) {
  const categories = new Intl.PluralRules(locale).resolvedOptions()
    .pluralCategories;
  const missing = [];
  const errors = [];
  for (const [text, info] of messages) {
    if (!Object.hasOwn(catalog, text)) {
      missing.push(text);
      continue;
    }
    const entry = catalog[text];
    if (info.plural) {
      if (!entry || typeof entry !== 'object') {
        errors.push(`"${text}" needs plural forms ${categories.join('/')}`);
        continue;
      }
      const english = new Set([info.one, englishOf(text)]);
      const stillEnglish = [];
      for (const category of categories) {
        const form = entry[category];
        if (typeof form !== 'string')
          errors.push(`"${text}" lacks the "${category}" form`);
        else if (blank(form))
          errors.push(`"${text}" [${category}] is empty: translate it`);
        else if (placeholders(form) !== placeholders(text))
          errors.push(`"${text}" [${category}] placeholders differ: ${form}`);
        else if (english.has(form) && hasLetters(form))
          stillEnglish.push(category);
      }
      if (stillEnglish.length && !sameAsEnglish.has(text))
        errors.push(
          `${STILL_ENGLISH(text, locale)} (forms ${stillEnglish.join('/')})`,
        );
    } else if (typeof entry !== 'string') {
      errors.push(`"${text}" must be a string`);
    } else if (blank(entry)) {
      errors.push(`"${text}" is empty: translate it`);
    } else if (placeholders(entry) !== placeholders(text)) {
      errors.push(`"${text}" placeholders differ: ${entry}`);
    } else if (
      entry === englishOf(text) &&
      hasLetters(entry) &&
      !sameAsEnglish.has(text)
    ) {
      errors.push(STILL_ENGLISH(text, locale));
    }
  }
  const stale = Object.keys(catalog).filter((text) => !messages.has(text));
  return { missing, stale, errors };
}

/**
 * What `--missing <locale>` prints: every missing entry, ready to translate.
 * A template, not a translation: the check rejects a string left empty and a
 * plural form left as the English.
 */
export function missingTemplate(locale, catalog, messages) {
  const categories = new Intl.PluralRules(locale).resolvedOptions()
    .pluralCategories;
  const out = {};
  for (const text of checkCatalog(locale, catalog, messages, new Set())
    .missing) {
    const info = messages.get(text);
    out[text] = info.plural
      ? Object.fromEntries(
          categories.map((category) => [
            category,
            category === 'one' ? info.one : text,
          ]),
        )
      : '';
  }
  return out;
}

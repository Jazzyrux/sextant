/**
 * Layer 2 — read messages out of markup.
 *
 * Given a file's HTML, lists the data-i18n* messages it declares and the
 * user-visible text it leaves unmarked. No file access.
 */
import { decodeHtml, hasWords, lineAt, normalize } from './text.mjs';

/**
 * Messages a markup file opts into with data-i18n*.
 * @returns {{key: string, where: string}[]}
 */
export function markupMessages(file, html) {
  const found = [];
  const TAG = /<([a-zA-Z][\w-]*)(\s[^>]*?)\/?>([^<]*)/gs;
  for (const [, tag, attrs, text] of html.matchAll(TAG)) {
    const where = `${file} <${tag}>`;
    if (/\sdata-i18n(\s|=|$)/.test(attrs)) {
      const context = attrs.match(/\sdata-i18n-context="([^"]*)"/);
      const message = normalize(decodeHtml(text));
      found.push({
        key: context ? `${decodeHtml(context[1])}|${message}` : message,
        where,
      });
    }
    for (const [, name] of attrs.matchAll(
      /\sdata-i18n-(title|aria-label|placeholder)\b/g,
    )) {
      const value = attrs.match(new RegExp(String.raw`\s${name}="([^"]*)"`));
      if (value) found.push({ key: decodeHtml(value[1]), where });
      else
        throw new Error(
          `${where}: data-i18n-${name} without a ${name} attribute`,
        );
    }
  }
  return found;
}

const VOID_TAGS = new Set(
  'area base br col embed hr img input link meta source track wbr'.split(' '),
);
const SKIP_TAGS = new Set(['script', 'style', 'svg', 'code', 'pre', 'title']);

/**
 * User-visible markup text without data-i18n*. Skipped, with everything
 * inside: translate="no" (text that stays as is, as in HTML),
 * data-i18n-runtime (page markup whose text code sets through t()), and icons
 * (aria-hidden, Material Symbols).
 */
export function unmarkedMarkup(file, html) {
  const found = [];
  const source = html.replace(/<!--[\s\S]*?-->|<![^>]*>/g, (c) =>
    c.replace(/[^\n]/g, ' '),
  );
  const TOKEN =
    /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  const stack = [];
  const skipping = () => stack.at(-1)?.skip === true;
  for (const match of source.matchAll(TOKEN)) {
    const [, closing, rawTag, attrs = '', selfClosing, text] = match;
    if (text !== undefined) {
      const top = stack.at(-1);
      const value = normalize(decodeHtml(text));
      if (!skipping() && hasWords(value) && !top?.marked)
        found.push({
          where: `${file}:${lineAt(source, match.index)}`,
          text: value,
        });
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (closing) {
      const at = stack.map((entry) => entry.tag).lastIndexOf(tag);
      if (at >= 0) stack.length = at;
      continue;
    }
    const skip =
      skipping() ||
      SKIP_TAGS.has(tag) ||
      /\stranslate="no"/.test(attrs) ||
      /\sdata-i18n-runtime\b/.test(attrs) ||
      /\saria-hidden="true"/.test(attrs) ||
      /class="[^"]*material-symbols/.test(attrs);
    if (!skip) {
      for (const [, name, value] of attrs.matchAll(
        /\s(title|aria-label|placeholder)="([^"]*)"/g,
      )) {
        if (
          hasWords(value) &&
          !new RegExp(String.raw`\sdata-i18n-${name}\b`).test(attrs)
        )
          found.push({
            where: `${file}:${lineAt(source, match.index)}`,
            text: `${name}="${decodeHtml(value)}"`,
          });
      }
    }
    if (!VOID_TAGS.has(tag) && !selfClosing)
      stack.push({ tag, skip, marked: /\sdata-i18n(\s|=|$)/.test(attrs) });
  }
  return found;
}

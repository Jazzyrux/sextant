/**
 * Layer 2 — pure text rules.
 *
 * Literal unquoting, HTML entities, whitespace, placeholders. No file, no
 * network, no decision about a catalogue.
 */

export function unquote(literal) {
  const body = literal.slice(1, -1);
  return body.replace(
    /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/gs,
    (_, esc) => {
      if (esc[0] === 'u' || esc[0] === 'x') {
        return String.fromCodePoint(parseInt(esc.replace(/[ux{}]/g, ''), 16));
      }
      return { n: '\n', t: '\t', r: '\r' }[esc] ?? esc;
    },
  );
}

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === '#') {
      const hex = name[1] === 'x' || name[1] === 'X';
      return String.fromCodePoint(
        parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10),
      );
    }
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

export const normalize = (text) => text.replace(/\s+/g, ' ').trim();

export const hasWords = (text) => /[A-Za-z]{2,}/.test(text);

export const lineAt = (source, index) =>
  source.slice(0, index).split('\n').length;

export const placeholders = (text) =>
  [...String(text).matchAll(/\{([A-Za-z0-9_]+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',');

/** The English a message shows: its text without the "context|" prefix. */
export const englishOf = (text) => text.slice(text.indexOf('|') + 1);

/** A translation with nothing to show: t() falls back to English for it. */
export const blank = (value) => value.trim() === '';

/** Words to read, beyond {placeholders}, codes and punctuation. */
export const hasLetters = (value) =>
  /\p{L}{2}/u.test(value.replace(/\{[^}]*\}/g, ''));

export const STILL_ENGLISH = (text, locale) =>
  `"${text}" is still English: translate it, or list it under "${locale}" in src/i18n/same-as-english.json`;

/** The text a literal shows: static template parts, HTML tags removed. */
export function visibleText(literal, html) {
  let body = literal
    .slice(1, -1)
    .replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, ' ');
  if (html) {
    const attrs = [
      ...body.matchAll(/\s(?:title|aria-label|placeholder|alt)="([^"]*)"/g),
    ].map((m) => m[1]);
    body = decodeHtml([body.replace(/<[^>]*>/g, ' '), ...attrs].join(' '));
  }
  const text = normalize(body);
  if (!hasWords(text)) return null;
  if (/\{[^{}]*:[^{}]*\}|^[\w-]+\s*:\s*[^;]+;/.test(text)) return null; // CSS
  if (/^(?:rgba?|hsla?)\(|\b\d+px\b/.test(text)) return null; // colours, fonts
  if (/^[a-z0-9_.:/-]+$/.test(text) || /^https?:/.test(text)) return null;
  return text;
}

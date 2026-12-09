/**
 * Layer 3 — the extraction use case.
 *
 * Composes layer 1 (the working tree) and layer 2 (the scanners) into the two
 * questions the check asks: which messages exist, and which UI text is not
 * marked.
 */
import {
  markupFiles,
  readMarkup,
  readSource,
  sourceFiles,
  trackedFiles,
} from './io.mjs';
import { markupMessages, unmarkedMarkup } from './scan-markup.mjs';
import { scriptMessages, unmarkedScript } from './scan-script.mjs';
import { lineAt } from './text.mjs';

// Text that never reaches the page as UI: tool results and descriptions for
// AI clients (MCP and the voice model).
const NOT_UI = [/^src\/tools\//];

/**
 * Every message the code can ask for.
 * @returns {Map<string, {plural: boolean, one?: string, where: string}>}
 */
export function extractMessages() {
  const messages = new Map();
  const add = (text, where, plural = null) => {
    if (!text) return;
    const known = messages.get(text);
    if (known && Boolean(known.plural) !== Boolean(plural)) {
      throw new Error(
        `${where}: "${text}" is used both as plural and plain text (also ${known.where})`,
      );
    }
    if (!known)
      messages.set(text, { plural: Boolean(plural), one: plural?.one, where });
  };

  for (const file of sourceFiles()) {
    for (const message of scriptMessages(file, readSource(file)))
      add(message.key, message.where, message.plural ?? null);
  }

  for (const file of markupFiles()) {
    for (const message of markupMessages(file, readMarkup(file)))
      add(message.key, message.where);
  }
  return messages;
}

/**
 * data-i18n* in a Vue template: views translate with t() as they render, so
 * their text follows the locale; the attributes are for static page markup.
 * Reads the whole single-file component, so lines are the file's own.
 */
export function markedTemplate(file, source) {
  const start = source.indexOf('<template>');
  if (start === -1) return [];
  const end = source.lastIndexOf('</template>');
  // Comments and attribute values are blanked, keeping every offset.
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  const template = source
    .slice(0, end === -1 ? undefined : end)
    .replace(/<!--[\s\S]*?-->/g, blank);
  const found = [];
  const TAG = /<[a-zA-Z][\w-]*((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  TAG.lastIndex = start + '<template>'.length;
  for (let tag; (tag = TAG.exec(template));) {
    const attrs = tag[1].replace(/"[^"]*"|'[^']*'/g, blank);
    const offset = tag.index + tag[0].length - 1 - tag[1].length;
    for (const match of attrs.matchAll(
      /(?<=\s)(?::|v-bind:)?(data-i18n[\w-]*)(?=[\s=/]|$)/g,
    ))
      found.push({
        where: `${file}:${lineAt(source, offset + match.index)}`,
        text: `${match[1]}: use t() in a Vue template`,
      });
  }
  return found;
}

/**
 * UI text that is not marked for translation: markup without data-i18n* and
 * string literals that reach the page without t(), tn() or msg().
 * Opt-outs: see unmarkedMarkup; in code, `// i18n-ignore` on or above the line.
 * @returns {{where: string, text: string}[]}
 */
export function findUnmarked() {
  const found = [];
  for (const file of markupFiles()) {
    found.push(...unmarkedMarkup(file, readMarkup(file)));
  }
  for (const file of trackedFiles('src/**/*.vue'))
    found.push(...markedTemplate(file, readSource(file)));
  for (const file of sourceFiles().filter(
    (name) => !NOT_UI.some((pattern) => pattern.test(name)),
  ))
    found.push(...unmarkedScript(file, readSource(file)));
  const seen = new Set();
  return found.filter(({ where, text }) => {
    const key = `${where}\0${text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

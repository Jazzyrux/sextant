/**
 * Layer 2 — read messages out of source code.
 *
 * Given a file's text, finds t(), tn() and msg() calls and the string literals
 * that reach the page without them. No file access.
 */
import { lineAt, unquote, visibleText } from './text.mjs';

const STRING = String.raw`'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\`(?:\\.|[^\`\\$])*\``;
const CALL = new RegExp(
  String.raw`\bt\(\s*(${STRING})\s*,\s*\{\s*context:\s*(${STRING})|\b(t|msg)\(\s*(${STRING})|\btn\(\s*[^,]+?,\s*(${STRING})\s*,\s*(${STRING})`,
  'g',
);

/**
 * Every message literal in one source file.
 * @returns {{key: string, where: string, plural?: {one: string}}[]}
 */
export function scriptMessages(file, source) {
  const found = [];
  for (const match of source.matchAll(CALL)) {
    const line = source.slice(0, match.index).split('\n').length;
    const where = `${file}:${line}`;
    if (match[1]) {
      found.push({
        key: `${unquote(match[2])}|${unquote(match[1])}`,
        where,
      });
    } else if (match[4]) {
      if (match[4][0] === '`' && match[4].includes('${')) continue;
      found.push({ key: unquote(match[4]), where });
    } else {
      found.push({
        key: unquote(match[6]),
        where,
        plural: { one: unquote(match[5]) },
      });
    }
  }
  return found;
}

// Where a string becomes UI text. Each pattern ends where the value starts.
const JS_SINKS = [
  /\.(?:textContent|innerText|innerHTML|outerHTML|title|placeholder|ariaLabel)\s*=(?!=)\s*/g,
  /\bsetAttribute\(\s*['"](?:title|aria-label|aria-valuetext|placeholder|alt)['"]\s*,\s*/g,
  /\b(?:createTextNode|insertAdjacentText)\(\s*(?:['"][a-z]+['"]\s*,\s*)?/g,
  /\binsertAdjacentHTML\(\s*['"][a-z]+['"]\s*,\s*/g,
  // Also showToast?.(…) and this._showToast(…).
  /\b_?(?:showToast|toast|setHint|announce|say)(?:\?\.)?\(\s*/g,
  // `status` values are often codes ('ok', 'auth-failed'); visibleText drops
  // those, so only readable text is reported. A name right after `?` is a
  // ternary branch (`ok ? status : 'Fallback'`), not a property.
  /(?:^|[{,\s])(?<!\?\s*)(?:label|title|tooltip|placeholder|hint|ariaLabel|accessibilityLabel|caption|subtitle|kicker|emptyText|blurb|countLabel|status|loadingLabel|statusMessage)\s*:\s*/gm,
];
// Layer status set by assignment: this._error = …, stats.lastError = …,
// error = … (a layer factory keeps its status in `let error`). Not checked:
// the declaration itself (`const error = …`, `let status = …`) and a default
// value in a parameter list or destructuring (see defaultValue).
const ASSIGNMENT_SINK =
  /(?<![\w$])(?<!\b(?:const|let|var)\s+)_?(?:error|lastError|loadingLabel|statusMessage|status)\s*(?:\?\?|\|\|)?=(?![=>])\s*/g;
JS_SINKS.push(ASSIGNMENT_SINK);

/**
 * Whether `name = value` at `nameStart` is a default (`(status = 'idle') =>`,
 * `const { error = '…' } = options`): it follows `(`, `[`, `{` or `,` and its
 * value ends at `,` or a closing bracket. An assignment statement ends at `;`.
 */
function defaultValue(source, nameStart, valueStart) {
  const before = source.slice(0, nameStart).trimEnd().at(-1);
  if (!before || !'([{,'.includes(before)) return false;
  const end = valueStart + expressionAt(source, valueStart).length;
  const after = source.slice(end).trimStart()[0];
  return Boolean(after) && ',)]}'.includes(after);
}
const MARKERS = /\b(?:t|tn|msg)\(/y;

/** The expression starting at `start`, up to its end at bracket depth 0. */
function expressionAt(source, start) {
  let depth = 0;
  let i = start;
  for (; i < source.length; i++) {
    const c = source[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(source, i);
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === ';' || c === ',')) break;
    else if (depth === 0 && c === '\n') {
      const next = source.slice(i + 1).match(/^\s*(\S\S?)/)?.[1] ?? '';
      const before = source.slice(start, i).trimEnd().at(-1) ?? '';
      if (!/^(\?|:|\+|\\.|&&|\|\|)/.test(next) && !/[?:+=&|(,]/.test(before))
        break;
    }
  }
  return source.slice(start, i);
}

function skipString(source, i) {
  const quote = source[i];
  for (let j = i + 1; j < source.length; j++) {
    if (source[j] === '\\') j++;
    else if (quote === '`' && source[j] === '$' && source[j + 1] === '{') {
      let depth = 1;
      for (j += 2; j < source.length && depth; j++) {
        if (source[j] === '{') depth++;
        else if (source[j] === '}') depth--;
        else if ('\'"`'.includes(source[j])) j = skipString(source, j);
      }
      j--;
    } else if (source[j] === quote) return j;
    else if (quote !== '`' && source[j] === '\n') return j;
  }
  return source.length;
}

/** String literals that sit in value position: not inside any call or index,
 * not compared, and not already passed to t/tn/msg. */
function valueLiterals(expression) {
  const literals = [];
  let callDepth = 0;
  const stack = [];
  for (let i = 0; i < expression.length; i++) {
    const c = expression[i];
    if (c === '(' || c === '[') {
      const isCall = c === '[' || /[\w$\])]\s*$/.test(expression.slice(0, i));
      stack.push(isCall);
      if (isCall) callDepth++;
      continue;
    }
    if (c === ')' || c === ']') {
      if (stack.pop()) callDepth--;
      continue;
    }
    MARKERS.lastIndex = i;
    if (MARKERS.test(expression)) {
      stack.push(true);
      callDepth++;
      i = MARKERS.lastIndex - 1;
      continue;
    }
    if (c !== "'" && c !== '"' && c !== '`') continue;
    const end = skipString(expression, i);
    const literal = expression.slice(i, end + 1);
    const before = expression.slice(0, i).trimEnd();
    const after = expression.slice(end + 1).trimStart();
    const compared =
      /(===|!==|==|!=|\bcase|\bin)$/.test(before) ||
      /^(===|!==|==|!=|in\b)/.test(after);
    if (callDepth === 0 && !compared) literals.push(literal);
    i = end;
  }
  return literals;
}

/** Blank out comments, keeping strings and line numbers intact. */
function withoutComments(source) {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = skipString(source, i);
      out += source.slice(i, end + 1);
      i = end;
    } else if (c === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      const stop = end < 0 ? source.length : end;
      out += ' '.repeat(stop - i);
      i = stop - 1;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else out += c;
  }
  return out;
}

/**
 * UI text in one script file that is not marked for translation.
 * @returns {{where: string, text: string}[]}
 */
export function unmarkedScript(file, original) {
  const found = [];
  const lines = original.split('\n');
  const source = withoutComments(original);
  const ignored = (line) =>
    /i18n-ignore/.test(lines[line - 1] ?? '') ||
    /i18n-ignore/.test(lines[line - 2] ?? '');
  for (const sink of JS_SINKS) {
    sink.lastIndex = 0;
    for (const match of source.matchAll(sink)) {
      const start = match.index + match[0].length;
      const line = lineAt(source, start);
      if (ignored(line)) continue;
      if (sink === ASSIGNMENT_SINK && defaultValue(source, match.index, start))
        continue;
      const html = /HTML/.test(match[0]);
      for (const literal of valueLiterals(expressionAt(source, start))) {
        const text = visibleText(literal, html);
        if (text) found.push({ where: `${file}:${line}`, text });
      }
    }
  }
  return found;
}

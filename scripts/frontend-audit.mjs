#!/usr/bin/env node
/**
 * Front-end architecture report.
 *
 * The design system only stays maintainable if its cost is visible: how many
 * sheets there are, how much weight the legacy id vocabulary still carries,
 * how many `!important` fight the cascade layer, how many colours bypass the
 * tokens, and how much of the UI actually composes the kit.
 *
 *   node scripts/frontend-audit.mjs          report only, always exit 0
 *   node scripts/frontend-audit.mjs --check   fail when a budget regresses
 *
 * Budgets are the numbers measured when the audit was introduced. Raise one
 * deliberately (and say why in the commit), never to silence a regression.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '..',
);
const STYLES = path.join(ROOT, 'src/ui/styles');
const KIT = path.join(ROOT, 'src/ui/kit');
const VIEWS = path.join(ROOT, 'src/ui/views');
const TOKENS_FILE = 'tokens.css';

/** Measured on the branch that introduced the audit. */
const BUDGET = {
  important: 1764,
  ids: 3800,
  hexOutsideTokens: 803,
};

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const override = (name, fallback) => {
  const match = argv.find((arg) => arg.startsWith(`--max-${name}=`));
  return match ? Number(match.split('=')[1]) : fallback;
};

function walk(dir, extension, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, extension, out);
    else if (entry.endsWith(extension)) out.push(full);
  }
  return out;
}

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Walk the stylesheet once: count selector-position ids, at-rules and hex
 * literals. Ids are only counted in a rule prelude, never in a declaration,
 * so a `#ffffff` value is a colour and a `#panel-id` selector is an id.
 */
function analyse(rawCss) {
  const css = stripComments(rawCss);
  const stats = {
    ids: 0,
    important: 0,
    hex: 0,
    media: 0,
    container: 0,
    rules: 0,
  };
  stats.important = (css.match(/!important/g) || []).length;
  stats.media = (css.match(/@media\b/g) || []).length;
  stats.container = (css.match(/@container\b/g) || []).length;
  stats.hex = (css.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;

  let prelude = '';
  let quote = null;
  for (let i = 0; i < css.length; i += 1) {
    const char = css[i];
    if (quote) {
      if (char === quote && css[i - 1] !== '\\') quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '{') {
      const head = prelude.trim();
      if (head && !head.startsWith('@')) {
        stats.rules += 1;
        stats.ids += (head.match(/#[A-Za-z_][\w-]*/g) || []).length;
      }
      prelude = '';
      continue;
    }
    if (char === '}' || char === ';') {
      prelude = '';
      continue;
    }
    prelude += char;
  }
  return stats;
}

function collectSheets() {
  // Recursive: a theme may be an index over `theme/<name>/*.css` modules, and
  // those modules carry the weight the index used to carry.
  return walk(STYLES, '.css')
    .map((full) => {
      const raw = readFileSync(full, 'utf8');
      const name = path.relative(STYLES, full).split(path.sep).join('/');
      return { name, lines: raw.split('\n').length, ...analyse(raw) };
    })
    .sort((a, b) => b.lines - a.lines);
}

function kitAdoption() {
  const kitFiles = readdirSync(KIT).filter((name) => name.endsWith('.vue'));
  const panels = walk(path.join(VIEWS, 'panels'), '.vue');
  const importers = panels.filter((file) =>
    // Panels import components one by one (`../../kit/UiButton.vue`) or through
    // the barrel (`ui/kit`): both are adoption.
    /from\s+['"][^'"]*\/kit\//.test(readFileSync(file, 'utf8')),
  );
  const views = walk(VIEWS, '.vue');
  const viewImporters = views.filter((file) =>
    // Panels import components one by one (`../../kit/UiButton.vue`) or through
    // the barrel (`ui/kit`): both are adoption.
    /from\s+['"][^'"]*\/kit\//.test(readFileSync(file, 'utf8')),
  );
  return {
    kitFiles: kitFiles.length,
    panels: panels.length,
    panelImporters: importers.length,
    views: views.length,
    viewImporters: viewImporters.length,
  };
}

const pad = (value, width) => String(value).padEnd(width);
const num = (value, width) => String(value).padStart(width);

const sheets = collectSheets();
const total = sheets.reduce(
  (sum, sheet) => ({
    lines: sum.lines + sheet.lines,
    ids: sum.ids + sheet.ids,
    important: sum.important + sheet.important,
    hex: sum.hex + sheet.hex,
    media: sum.media + sheet.media,
    container: sum.container + sheet.container,
    rules: sum.rules + sheet.rules,
  }),
  { lines: 0, ids: 0, important: 0, hex: 0, media: 0, container: 0, rules: 0 },
);
const tokensHex = sheets.find((sheet) => sheet.name === TOKENS_FILE)?.hex ?? 0;

console.log('\nFront-end architecture report\n');
console.log(
  pad('sheet', 30) +
    num('lines', 7) +
    num('rules', 7) +
    num('ids', 6) +
    num('!imp', 6) +
    num('hex', 6) +
    num('@media', 8) +
    num('@cont', 7),
);
for (const sheet of sheets.slice(0, 15)) {
  console.log(
    pad(sheet.name, 30) +
      num(sheet.lines, 7) +
      num(sheet.rules, 7) +
      num(sheet.ids, 6) +
      num(sheet.important, 6) +
      num(sheet.hex, 6) +
      num(sheet.media, 8) +
      num(sheet.container, 7),
  );
}
console.log(
  pad(`TOTAL (${sheets.length} sheets)`, 30) +
    num(total.lines, 7) +
    num(total.rules, 7) +
    num(total.ids, 6) +
    num(total.important, 6) +
    num(total.hex, 6) +
    num(total.media, 8) +
    num(total.container, 7),
);

console.log('\nTop id-selector sheets:');
for (const sheet of [...sheets].sort((a, b) => b.ids - a.ids).slice(0, 10)) {
  if (sheet.ids === 0) break;
  console.log(`  ${pad(sheet.name, 30)}${num(sheet.ids, 6)}`);
}

const adoption = kitAdoption();
console.log('\nComponent kit:');
console.log(`  components:            ${adoption.kitFiles}`);
console.log(
  `  panels importing kit:  ${adoption.panelImporters}/${adoption.panels}`,
);
console.log(
  `  views importing kit:   ${adoption.viewImporters}/${adoption.views}`,
);

const hexOutsideTokens = total.hex - tokensHex;
const budget = {
  important: override('important', BUDGET.important),
  ids: override('ids', BUDGET.ids),
  hexOutsideTokens: override('hex', BUDGET.hexOutsideTokens),
};
console.log('\nBudget (debt ceilings, not targets):');
for (const key of Object.keys(budget)) {
  const value =
    key === 'hexOutsideTokens'
      ? hexOutsideTokens
      : total[key === 'ids' ? 'ids' : key];
  const state = value > budget[key] ? 'OVER' : 'ok';
  console.log(
    `  ${pad(key, 16)}${num(value, 6)} / ${num(budget[key], 6)}  ${state}`,
  );
}

if (check) {
  const regressions = Object.entries(budget).filter(([key, ceiling]) => {
    const value = key === 'hexOutsideTokens' ? hexOutsideTokens : total[key];
    return value > ceiling;
  });
  if (regressions.length) {
    console.error(
      `\nBudget regression: ${regressions.map(([key]) => key).join(', ')}.`,
    );
    console.error(
      'Reduce the debt, or raise the ceiling deliberately in scripts/frontend-audit.mjs.',
    );
    process.exit(1);
  }
  console.log('\nBudget check passed: no new debt.\n');
}

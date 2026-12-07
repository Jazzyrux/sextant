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

/** Measured after the kit-adoption wave: each migration lowers a ceiling. */
const BUDGET = {
  important: 1752,
  ids: 3760,
  hexOutsideTokens: 730,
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

/**
 * The kit/theme split, enforced instead of documented.
 *
 * `kit.css` owns the anatomy of a kit class: box, spacing, frame, radius, type.
 * A theme owns colour and material — the values behind the semantic tokens and
 * the skins of the states and variants. A theme must therefore never re-declare
 * a *structural* property that the kit already sets on the same class: two
 * sheets declaring it at equal specificity is exactly the race this audit
 * closes. Colour properties (`background`, `color`, `border-color`,
 * `box-shadow`, `filter`, `opacity`…) stay allowed; state selectors (`:hover`,
 * `[aria-pressed]`, `--on`) are skins by definition and are not counted.
 */
const STRUCTURAL =
  /^(?:box-sizing|display|position|inset|top|right|bottom|left|z-index|float|clear|flex|flex-(?:direction|wrap|flow|grow|shrink|basis)|grid|grid-(?:template|template-columns|template-rows|auto-flow|auto-columns|auto-rows|column|row)|gap|row-gap|column-gap|width|height|min-width|min-height|max-width|max-height|padding|padding-(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)|margin|margin-(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)|border|border-(?:width|style|radius|top|right|bottom|left|block|inline|start-start|start-end|end-start|end-end)|font|font-(?:family|size|weight|style|stretch)|line-height|letter-spacing|text-transform|white-space|overflow|overflow-(?:x|y)|align-items|align-self|align-content|justify-content|justify-items|justify-self|place-items|place-content|order)$/;

function declarations(sheet) {
  const text = stripComments(readFileSync(sheet, 'utf8'));
  const byClass = new Map();
  const rule = /([^{}@]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rule.exec(text))) {
    const selectors = match[1].split(',').map((s) => s.trim());
    const props = new Set();
    for (const decl of match[2].split(';')) {
      const colon = decl.indexOf(':');
      if (colon === -1) continue;
      props.add(decl.slice(0, colon).trim());
    }
    for (const selector of selectors) {
      if (!selector || selector.includes(':') || selector.includes('[')) continue;
      // A compound class (`.ui-button.panel-collapse-btn`) is a variant skin,
      // not the primitive's own box: only the plain class is the kit's anatomy.
      const allClasses = selector.match(/\.[A-Za-z][\w-]*/g) || [];
      if (allClasses.length !== 1) continue;
      const classes = selector.match(/\.ui-[a-z0-9_-]+/g);
      if (!classes || classes.length !== 1) continue;
      for (const prop of props) {
        const key = `${classes[0]} ${prop}`;
        if (!byClass.has(key)) byClass.set(key, 0);
        byClass.set(key, byClass.get(key) + 1);
      }
    }
  }
  return byClass;
}

function kitThemeConflicts() {
  const kit = declarations(path.join(STYLES, 'kit.css'));
  const conflicts = [];
  for (const sheet of walk(path.join(STYLES, 'theme'), '.css')) {
    for (const [key, count] of declarations(sheet)) {
      if (!kit.has(key) || count === 0) continue;
      const [cls, prop] = key.split(' ');
      if (!STRUCTURAL.test(prop)) continue;
      conflicts.push({ sheet: path.relative(ROOT, sheet), cls, prop });
    }
  }
  return conflicts;
}

/**
 * Stacking: a document plane is a name from tokens.css.
 *
 * The front end used to carry two unrelated ladders — 0–300 in the chrome and
 * 12000+ for dialogs — plus a theme that forced `z-index: 30 !important` on the
 * panel column, which put every panel under the title bar and the dock. A
 * literal from 10 up is therefore a second ladder: it will drift, and nothing
 * reports the drift. Values under 10 stay allowed because they order siblings
 * inside one component (a badge over a thumbnail, a needle in its track), which
 * is local, not a document plane.
 */
const LOCAL_STEP = 10;

function zIndexLiterals() {
  const found = [];
  for (const sheet of walk(STYLES, '.css')) {
    if (path.basename(sheet) === TOKENS_FILE) continue;
    const text = stripComments(readFileSync(sheet, 'utf8'));
    const declaration = /z-index\s*:\s*([^;}]+)/g;
    let match;
    while ((match = declaration.exec(text))) {
      const value = match[1].trim();
      if (!/^-?\d+$/.test(value)) continue;
      if (Math.abs(Number(value)) < LOCAL_STEP) continue;
      found.push({ sheet: path.relative(ROOT, sheet), value });
    }
  }
  return found;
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

const conflicts = kitThemeConflicts();
console.log('\nKit/theme split (a theme must not re-declare kit anatomy):');
console.log(`  conflicting declarations: ${conflicts.length} / 0 expected`);
for (const c of conflicts.slice(0, 8)) {
  console.log(`    ${c.cls} { ${c.prop} } — ${c.sheet}`);
}

const stacking = zIndexLiterals();
console.log('\nStacking (one named plane, no second ladder):');
console.log(`  literal z-index >= ${LOCAL_STEP}:   ${stacking.length} / 0 expected`);
for (const s of stacking.slice(0, 8)) {
  console.log(`    z-index: ${s.value} — ${s.sheet}`);
}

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
  if (stacking.length) {
    console.error(
      `\nStacking literal: ${stacking.length} declaration(s) use a number instead of a plane.`,
    );
    console.error(
      'Read --z-… from src/ui/styles/tokens.css (--z-panel, --z-popup, --z-dock, --z-floating, --z-overlay…). A theme never owns a plane.',
    );
    process.exit(1);
  }
  if (conflicts.length) {
    console.error(
      `\nKit/theme anatomy conflict: ${conflicts.length} declaration(s) live in both kit.css and a theme sheet.`,
    );
    console.error(
      'Anatomy belongs to kit.css, colour and material to the theme. Move the declaration, do not out-rank it.',
    );
    process.exit(1);
  }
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

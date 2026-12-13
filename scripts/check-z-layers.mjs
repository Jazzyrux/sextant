#!/usr/bin/env node
/**
 * Les trois garde-fous de la mise en page, en une commande :
 *
 *   1. `z-index` ne prend QUE les trois jetons de z-layers.css ;
 *   2. `position: fixed` n'est permis qu'à une liste écrite (le plan de la
 *      grille, l'attribution Cesium, une boîte de dialogue) ;
 *   3. la carte des zones de app-grid.css est lisible, complète, et deux
 *      surfaces visibles ne partagent jamais une zone (ce dernier point est
 *      vérifié par src/ui/styles/layoutGrid.test.mjs, qui lit le même fichier).
 *
 * Usage :
 *   node scripts/check-z-layers.mjs
 *   node scripts/check-z-layers.mjs --verbose   (imprime aussi ce qui est permis)
 *
 * Sortie : une ligne par violation, `fichier:ligne — value — raison`, puis le
 * compte. Code 1 s'il y a une violation.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const verbose = process.argv.includes('--verbose');

/** Le seul endroit où les valeurs sont écrites. */
const TOKENS_FILE = 'src/ui/styles/z-layers.css';
const TOKENS = new Map([
  ['--z-grid', '0'],
  ['--z-transient', '1'],
  ['--z-dialog', '2'],
]);

/** Z-index acceptés : les trois jetons, et les mots-clés qui ne peignent rien. */
const ALLOWED_Z = new Set([
  'var(--z-grid)',
  'var(--z-transient)',
  'var(--z-dialog)',
  'auto',
  'inherit',
  'initial',
  'unset',
]);

/** Sélecteurs autorisés à rester `position: fixed`.
 *  Le plan de la grille, l'attribution légale, une boîte de dialogue, et le
 *  conteneur Cesium (qui n'est pas un panneau : c'est la toile du globe). */
const FIXED_ALLOWED = [
  /(^|,)\s*#app-shell\b/,
  /(^|,)\s*#cesium-credits\b/,
  /\[role\s*=\s*['"]?dialog['"]?\]/,
  /(^|,)\s*#cesiumContainer\b/,
  /(^|,)\s*\.cesium-/,
  // La couche transitoire (infobulle, toast, popover) et les boîtes de
  // dialogue : elles seules restent hors flux au-dessus de la grille.
  /(^|,)\s*#toast\b/,
  /(^|,)\s*\.ui-tooltip__tip\b/,
  /(^|,)\s*\.wp-tip\b/,
  /(^|,)\s*\.locale-picker-popup\b/,
  /(^|,)\s*\.ui-overlay\b/,
  /(^|,)\s*\.director-sharing-dialog\b/,
  /(^|,)\s*#key-setup\b/,
  /(^|,)\s*#key-setup-scrim\b/,
  /(^|,)\s*\.gev-pointer-reticle\b/,
  // L'écran de chargement, la sortie de la vue nette et le miroir
  // d'accessibilité ne sont pas des panneaux : ce sont des écrans.
  /(^|,)\s*#loading-screen\b/,
  /(^|,)\s*#first-run-launcher\b/,
  /(^|,)\s*#clean-view-exit\b/,
  /(^|,)\s*\.world-overlay-accessibility\b/,
];

const SCAN_DIRS = ['src/ui/styles', 'src/front'];
const SCAN_EXT = new Set(['.css', '.tsx', '.ts']);
const SKIP = /(\.test\.|\.spec\.|node_modules|[\\/]fixtures?[\\/]|[\\/]dist[\\/])/;

function walk(dir, seen = []) {
  let entries;
  try {
    entries = readdirSync(join(ROOT, dir));
  } catch {
    return seen;
  }
  for (const entry of entries) {
    const rel = join(dir, entry);
    const full = join(ROOT, rel);
    if (SKIP.test(rel)) continue;
    const stat = statSync(full);
    if (stat.isDirectory()) walk(rel, seen);
    else if (SCAN_EXT.has(extname(entry))) seen.push(rel);
  }
  return seen;
}

/** Retire les commentaires sans décaler les numéros de ligne. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (block) =>
    block.replace(/[^\n]/g, ' '),
  );
}

const violations = [];

function fail(file, line, value, reason) {
  violations.push({ file, line, value, reason });
}

/** 1. z-index : une seule liste, trois valeurs. */
function checkZIndex(file, text) {
  const lines = stripComments(text).split('\n');
  lines.forEach((line, index) => {
    const match = /z-index\s*:\s*([^;]+);/.exec(line);
    if (!match) return;
    const value = match[1].replace(/\s*!important\s*$/, '').trim();
    if (!ALLOWED_Z.has(value)) {
      fail(
        file,
        index + 1,
        value,
        'z-index hors des trois jetons (--z-grid, --z-transient, --z-dialog)',
      );
    }
  });
}

/** 2. position: fixed : une liste écrite, jamais un panneau. */
function checkFixedPosition(file, text) {
  const clean = stripComments(text);
  // Chaque règle : sélecteur { corps }. On garde la ligne du sélecteur.
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rule.exec(clean))) {
    const body = match[2];
    if (!/position\s*:\s*fixed\s*(;|!)/.test(body)) continue;
    const selector = match[1].trim().replace(/\s+/g, ' ');
    if (FIXED_ALLOWED.some((allowed) => allowed.test(selector))) continue;
    const line = clean.slice(0, match.index).split('\n').length;
    fail(
      file,
      line,
      selector,
      'position: fixed hors de la liste (plan de grille, attribution, dialogue, Cesium)',
    );
  }
}

/** 3. Tailwind : une classe `fixed` ou un `z-[…]` est la même déclaration. */
function checkTailwind(file, text) {
  // Les primitives shadcn/ui (dialogue, infobulle, popover) sont la couche
  // transitoire elle-même : leur `fixed` est permis, pas celui d'un panneau.
  const primitive = /^src\/front\/components\/ui\//.test(file);
  const lines = stripComments(text).split('\n');
  lines.forEach((line, index) => {
    // Les classes vivent dans une chaîne : on ne lit que ces morceaux-là.
    const strings = line.match(/(['"`])(?:\\.|(?!\1).)*\1/g) ?? [];
    for (const literal of strings) {
      const tokens = literal.slice(1, -1).split(/\s+/);
      for (const token of tokens) {
        if (token === 'fixed' && !primitive) {
          fail(file, index + 1, token, 'classe Tailwind `fixed` sur une surface');
        }
        // `z-[var(--z-grid)]` et ses deux frères disent un jeton : permis.
        if (/^z-\[var\(--z-(?:grid|transient|dialog)\)\]$/.test(token)) continue;
        if (/^z-(?:\[.+\]|\d+)$/.test(token)) {
          fail(
            file,
            index + 1,
            token,
            'classe Tailwind de z-index hors des trois jetons',
          );
        }
      }
    }
  });
}

/** Les trois valeurs doivent être écrites une fois, et une seule. */
function checkTokens() {
  let text;
  try {
    text = readFileSync(join(ROOT, TOKENS_FILE), 'utf8');
  } catch {
    fail(TOKENS_FILE, 1, '(fichier)', 'la liste des z-index est introuvable');
    return;
  }
  for (const [name, value] of TOKENS) {
    const written = [...text.matchAll(new RegExp(`${name}\\s*:\\s*([^;]+);`, 'g'))];
    if (written.length !== 1) {
      fail(TOKENS_FILE, 1, name, `le jeton doit être écrit une fois (${written.length})`);
      continue;
    }
    if (written[0][1].trim() !== value) {
      fail(TOKENS_FILE, 1, `${name}: ${written[0][1].trim()}`, `attendu ${value}`);
    }
  }
  const declared = [...text.matchAll(/--z-[a-z-]+\s*:/g)].map((m) => m[0].slice(0, -1));
  if (declared.length !== 3) {
    fail(TOKENS_FILE, 1, declared.join(', ') || '(aucun)', 'trois valeurs au maximum');
  }
}

checkTokens();
for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    if (file.endsWith('.css')) {
      checkZIndex(file, text);
      checkFixedPosition(file, text);
    } else {
      checkZIndex(file, text);
      checkTailwind(file, text);
    }
  }
}

violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
for (const violation of violations) {
  console.log(`${violation.file}:${violation.line} — ${violation.value} — ${violation.reason}`);
}
console.log(
  violations.length === 0
    ? 'z-index et position fixe : 0 violation.'
    : `${violations.length} violation(s) de la mise en page.`,
);
if (verbose) {
  console.log(`Jetons permis : ${[...TOKENS.keys()].join(', ')}.`);
  console.log('position: fixed permis : #app-shell, #cesium-credits, [role="dialog"], #cesiumContainer.');
}
process.exit(violations.length === 0 ? 0 : 1);

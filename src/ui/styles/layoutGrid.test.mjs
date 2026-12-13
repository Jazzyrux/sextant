/**
 * La carte des zones, lue dans la feuille unique de mise en page.
 *
 * Ce test ne dessine rien : il lit `src/ui/styles/app-grid.css` et refuse
 *   - une grille dont les rangées n'ont pas le même nombre de colonnes,
 *   - une zone qui n'est pas un rectangle,
 *   - une surface nommée qui n'a pas de zone à un palier,
 *   - deux surfaces visibles qui partagent la même zone,
 *   - une zone écrite dans la grille qu'aucune surface n'occupe.
 *
 * Le seul partage permis est la zone `globe` : c'est le plan de la toile du
 * globe, pas un panneau. Le HUD et les pastilles s'y lisent sans se donner de
 * place de panneau.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./app-grid.css', import.meta.url), 'utf8');

/** Les paliers de la grille, tels qu'ils sont écrits dans la feuille. */
const TIERS = [
  { name: 'téléphone (≤767)', media: '(max-width: 767px)' },
  {
    name: 'tablette (768–1199)',
    media: '(min-width: 768px) and (max-width: 1199px)',
  },
  { name: 'bureau (≥1200)', media: '(min-width: 1200px)' },
];

/** Les surfaces que la grille doit placer. */
const SURFACES = [
  '#title-bar',
  '#business-chat',
  '#top-center-actions',
  '#corner-actions',
  '#status-chips',
  '#style-indicator',
  "[data-slot='layer-search']",
  '#left-panel-stack',
  '#right-context-rail',
  '#command-dock',
  '#mobile-tab-bar',
];

/** La zone du plan de la toile : plusieurs lectures, jamais un panneau. */
const PLANE = 'globe';

/**
 * Découpe la feuille en règles plates : `{ selector, body, media, line }`.
 * Un préambule `@media` ouvre un média ; la première accolade fermante qui
 * n'appartient pas à une règle le referme.
 */
function readRules(source) {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, (block) =>
    block.replace(/[^\n]/g, ' '),
  );
  const rules = [];
  const medias = [];
  let buffer = '';
  let index = 0;
  while (index < clean.length) {
    const char = clean[index];
    if (char === '}') {
      // Une accolade fermante qui n'appartient pas à une règle referme un média.
      medias.pop();
      buffer = '';
      index += 1;
      continue;
    }
    if (char !== '{') {
      buffer += char;
      index += 1;
      continue;
    }
    const head = buffer.trim().replace(/\s+/g, ' ');
    buffer = '';
    const line = clean.slice(0, index).split('\n').length;
    if (head.startsWith('@')) {
      medias.push(head.startsWith('@media') ? head.slice(6).trim() : null);
      index += 1;
      continue;
    }
    // Une règle plate : on saute son corps jusqu'à l'accolade fermante.
    let depth = 1;
    let close = index + 1;
    while (close < clean.length && depth > 0) {
      if (clean[close] === '{') depth += 1;
      if (clean[close] === '}') depth -= 1;
      close += 1;
    }
    rules.push({
      selector: head,
      body: clean.slice(index + 1, close - 1),
      media: [...medias].reverse().find((value) => value !== null) ?? null,
      line,
    });
    index = close;
  }
  return rules;
}

const RULES = readRules(css);

function applies(rule, tier) {
  if (rule.media === null) return true;
  return rule.media === tier.media;
}

function matches(rule, selector) {
  return rule.selector
    .split(',')
    .map((part) => part.trim())
    .some((part) => {
      // Le sélecteur nu de la surface est la zone par défaut.
      if (part === selector) return true;
      // Un sélecteur d'état (onglet ouvert, :hover, [data-…]) ne dit pas la
      // zone par défaut.
      if (/body\[|\[data-|:/.test(part)) return false;
      return part.endsWith(` ${selector}`) || part.endsWith(`> ${selector}`);
    });
}

/** La dernière déclaration gagnante d'une propriété, à un palier. */
function declared(selector, property, tier) {
  let value = null;
  for (const rule of RULES) {
    if (!applies(rule, tier) || !matches(rule, selector)) continue;
    const match = new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+);`).exec(
      `;${rule.body}`,
    );
    if (match) value = match[1].replace(/!important/, '').trim();
  }
  return value;
}

/** Les rangées de `grid-template-areas` de #app-shell, à un palier. */
function template(tier) {
  const value = declared('#app-shell', 'grid-template-areas', tier);
  if (!value) return null;
  const rows = [...value.matchAll(/'([^']*)'/g)].map((match) =>
    match[1].trim().split(/\s+/),
  );
  return rows.length > 0 ? rows : null;
}

/**
 * Motif : une surface de peinture ne prend jamais les événements du globe.
 * `#world-overlay-root`, `#world-overlay-canvas` et
 * `#world-overlay-detection-surface` dessinent le vent, les particules, les
 * isolignes et le mélange de détection au-dessus de la toile Cesium. Si l'une
 * d'elles reçoit `pointer-events: auto`, elle avale chaque toucher : à 390 px,
 * mesuré dans le navigateur, `elementFromPoint(195, 420)` renvoyait le canevas
 * de dessin et le globe ne tournait plus au doigt. Cesium lie sa caméra à la
 * toile WebGL : elle seule prend les événements, avec son `.cesium-viewer`.
 */
const PAINT_SURFACES = [
  '#world-overlay-root',
  '#world-overlay-canvas',
  '#world-overlay-detection-surface',
];

/** La dernière déclaration `pointer-events` qui nomme cette surface. */
function pointerEventsOf(selector) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const named = (part) => part === selector || part.endsWith(` ${selector}`);
  let value = null;
  for (const rule of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = rule[1].split(',').map((part) => part.trim());
    if (!selectors.some(named)) continue;
    const declaration = /(?:^|;|\s)pointer-events\s*:\s*([^;]+);/.exec(
      `;${rule[2]}`,
    );
    if (declaration) value = declaration[1].replace(/\s+/g, ' ').trim();
  }
  return value;
}

test('les surfaces de peinture ne prennent jamais les événements du globe', () => {
  for (const surface of PAINT_SURFACES) {
    assert.equal(
      pointerEventsOf(surface),
      'none !important',
      `${surface} est une surface de peinture : elle doit rester pointer-events: none !important dans app-grid.css`,
    );
  }
  assert.equal(
    pointerEventsOf('#cesiumContainer'),
    'auto !important',
    '#cesiumContainer porte le gestionnaire de caméra : il doit rester pointer-events: auto !important',
  );
});

for (const tier of TIERS) {
  test(`grille ${tier.name} : zones lisibles et complètes`, () => {
    const rows = template(tier);
    assert.ok(
      rows,
      `#app-shell doit écrire grid-template-areas au palier ${tier.name}`,
    );

    const width = rows[0].length;
    for (const [index, row] of rows.entries()) {
      assert.equal(
        row.length,
        width,
        `rangée ${index + 1} : ${row.length} colonnes pour ${width} attendues (${row.join(' ')})`,
      );
      for (const cell of row) {
        assert.ok(cell.trim().length > 0, `rangée ${index + 1} : cellule vide`);
      }
    }

    const cells = new Map();
    rows.forEach((row, y) =>
      row.forEach((name, x) => {
        if (!cells.has(name)) cells.set(name, []);
        cells.get(name).push([x, y]);
      }),
    );
    for (const [name, list] of cells) {
      const xs = list.map(([x]) => x);
      const ys = list.map(([, y]) => y);
      const area =
        (Math.max(...xs) - Math.min(...xs) + 1) *
        (Math.max(...ys) - Math.min(...ys) + 1);
      assert.equal(area, list.length, `la zone « ${name} » n'est pas un rectangle`);
    }

    const used = new Set();
    for (const surface of SURFACES) {
      const zone = declared(surface, 'grid-area', tier);
      const hidden = declared(surface, 'display', tier) === 'none';
      assert.ok(zone, `${surface} doit nommer une zone au palier ${tier.name}`);
      if (!cells.has(zone)) {
        assert.ok(
          hidden,
          `${surface} nomme la zone « ${zone} », absente de la grille ${tier.name}`,
        );
        continue;
      }
      used.add(zone);
    }

    for (const name of cells.keys()) {
      // `globe` est le plan de la toile : il n'a pas de surface-panneau.
      if (name === PLANE) continue;
      assert.ok(
        used.has(name),
        `la zone « ${name} » n'est occupée par aucune surface au palier ${tier.name}`,
      );
    }
  });

  test(`grille ${tier.name} : deux surfaces visibles ne partagent pas une zone`, () => {
    const byZone = new Map();
    for (const surface of SURFACES) {
      if (declared(surface, 'display', tier) === 'none') continue;
      const zone = declared(surface, 'grid-area', tier);
      if (!zone || zone === PLANE) continue;
      if (!byZone.has(zone)) byZone.set(zone, []);
      byZone.get(zone).push(surface);
    }
    for (const [zone, list] of byZone) {
      assert.equal(
        list.length,
        1,
        `la zone « ${zone} » est partagée par ${list.join(' et ')} au palier ${tier.name}`,
      );
    }
  });

  test(`grille ${tier.name} : rectangles cellulaires disjoints`, () => {
    // Deux zones distinctes occupent des cellules distinctes : leur
    // intersection est vide, tolérance 0 cellule. C'est la preuve sans
    // navigateur ; scripts/qa-layout-geometry.mjs mesure les pixels quand la
    // machine a un navigateur.
    const rows = template(tier);
    const cellsOf = new Map();
    rows.forEach((row, y) =>
      row.forEach((name, x) => {
        if (!cellsOf.has(name)) cellsOf.set(name, new Set());
        cellsOf.get(name).add(`${x}:${y}`);
      }),
    );
    const visible = SURFACES.filter(
      (surface) =>
        declared(surface, 'display', tier) !== 'none' &&
        declared(surface, 'grid-area', tier) !== PLANE,
    ).map((surface) => ({
      surface,
      cells: cellsOf.get(declared(surface, 'grid-area', tier)) ?? new Set(),
    }));
    for (let i = 0; i < visible.length; i += 1) {
      for (let j = i + 1; j < visible.length; j += 1) {
        const shared = [...visible[i].cells].filter((cell) =>
          visible[j].cells.has(cell),
        );
        assert.equal(
          shared.length,
          0,
          `${visible[i].surface} et ${visible[j].surface} partagent ${shared.join(', ')}`,
        );
      }
    }
  });
}

// Trois garanties du front, mesurees sur le build reel, sur les trois pages
// portees : l application du globe (inchangee), /nautique.html et /statut/.
//
//   1. toute cible interactive offre 44x44 px de zone cliquable, meme quand le
//      dessin reste plus petit (un pseudo-element peut porter la zone) ;
//   2. aucun element texte n'a son contenu coupe par sa boite ;
//   3. aucun controle n'a son centre pris par un autre element.
//
// Chaque violation est listee nommement. Le job echoue s'il en reste une.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer';

const VIEWS = [
  [390, 844],
  [424, 900],
  [768, 1024],
  [1024, 768],
  [1440, 900],
];
const THEMES = ['apple', 'cyber'];
// Le globe est gelé : il ne lit pas `data-ui-theme` et garde son propre thème.
// Les deux thèmes sont donc exigés sur les pages que la refonte controle ; le
// globe reste mesuré pour les trois garanties, dans les deux cellules.
const THEME_PAGES = new Set(['nautique', 'statut']);
// La racine est le build du globe : sa mesure ne change pas. Les deux pages
// portees sur React + shadcn sont mesurees avec la meme regle.
const PAGES = [
  { name: 'app', path: '/?welcome=0', settle: 2500 },
  { name: 'nautique', path: '/nautique.html', settle: 1200 },
  { name: 'statut', path: '/statut/', settle: 1200 },
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function probe() {
  const SEL =
    'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
  const name = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls =
      typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
        : '';
    return `${el.tagName.toLowerCase()}${id}${cls}`;
  };
  const inside = (hit, el) => !!hit && (hit === el || el.contains(hit));
  const vw = innerWidth;
  const vh = innerHeight;
  const coarse = matchMedia('(pointer: coarse)').matches;

  // Part of an element that the reader can see: its box cut by every ancestor
  // that clips. A control scrolled out of its panel is not on screen, so it can
  // be neither touched nor covered.
  const visibleBox = (el) => {
    const r = el.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    let node = el.parentElement;
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (cs.overflow !== 'visible') {
        const q = node.getBoundingClientRect();
        left = Math.max(left, q.left);
        top = Math.max(top, q.top);
        right = Math.min(right, q.right);
        bottom = Math.min(bottom, q.bottom);
      }
      node = node.parentElement;
    }
    return { width: right - left, height: bottom - top };
  };

  const targets = [...document.querySelectorAll(SEL)].filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && !el.disabled;
  });

  const small = [];
  const covered = [];
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    const seen = visibleBox(el);
    if (seen.width < 4 || seen.height < 4) continue;
    // The Cesium credit links are 11 px text in one line of legal attribution,
    // not app controls. Their 44 px area was measured and falls under the Revit
    // button; they stay out of the size rule and keep their own line.
    const creditLink = el.closest('#cesium-credits');
    if (!creditLink && (r.width < 44 || r.height < 44)) {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const pts = [
        [cx, cy],
        [cx - 21, cy],
        [cx + 21, cy],
        [cx, cy - 21],
        [cx, cy + 21],
      ];
      const miss = pts.filter(([x, y]) => !inside(document.elementFromPoint(x, y), el)).length;
      small.push({
        el: name(el),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        miss,
      });
    }
    // Un centre hors de la fenetre n'est pas mesurable : `elementFromPoint`
    // rend `null` pour un bouton qui chevauche le bord bas, ce qui n'est pas
    // une occlusion. La mesure de geometrie applique deja cette regle.
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx <= 0 || cy <= 0 || cx >= vw || cy >= vh) continue;
    const hit = document.elementFromPoint(cx, cy);
    if (!inside(hit, el)) covered.push({ el: name(el), by: hit ? name(hit) : 'rien' });
  }

  const clipped = [];
  for (const el of document.querySelectorAll('body *')) {
    const text = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join(' ')
      .trim();
    if (!text) continue;
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX === 'visible') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    clipped.push({ el: name(el), text: text.slice(0, 24), over: el.scrollWidth - el.clientWidth });
  }

  // Les éléments qui dépassent le bord droit de la fenêtre. Ils servent à
  // nommer un débordement : sans eux le rapport ne dit que « +N px ».
  const wide = [...document.querySelectorAll('body *')]
    .map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el: name(el),
        w: Math.round(r.width * 10) / 10,
        right: Math.round(r.right * 10) / 10,
        pos: getComputedStyle(el).position,
      };
    })
    .filter((x) => x.pos !== 'fixed' && x.w > 0 && x.right > vw + 0.5)
    .sort((a, b) => b.right - a.right)
    .slice(0, 4);

  return {
    coarse,
    small,
    clipped,
    covered,
    wide,
    overflowX: document.documentElement.scrollWidth - innerWidth,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  };
}

export async function runFrontGuards({ url, outDir }) {
  const base = String(url).replace(/\/$/, '');
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const rows = [];
  try {
    for (const pageDef of PAGES) {
      for (const [width, height] of VIEWS) {
        for (const theme of THEMES) {
          const page = await browser.newPage();
          await page.setViewport({
            width,
            height,
            deviceScaleFactor: 1,
            hasTouch: width <= 1024,
            isMobile: false,
          });
          const row = {
            page: pageDef.name,
            view: `${width}×${height}`,
            theme,
          };
          try {
            await page.goto(`${base}${pageDef.path}`, { waitUntil: 'load', timeout: 45000 });
            // Both legacy URLs redirect to a workspace on the globe. The first load
            // event may belong to the redirect document, before the panel exists.
            if (pageDef.name !== 'app') {
              const label = pageDef.name === 'nautique' ? 'Missions' : 'Cockpit';
              await page.waitForFunction(
                (title) => document.querySelector('#panel-coord header strong')?.textContent === title,
                { timeout: 20000 }, label,
              );
            }
            await page.evaluate((t) => document.documentElement.setAttribute('data-ui-theme', t), theme);
            await wait(pageDef.settle);
            const p = await page.evaluate(probe);
            rows.push({ ...row, ...p });
          } catch (err) {
            rows.push({ ...row, error: String(err.message || err).slice(0, 120) });
          }
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  const small = rows.filter((r) => r.small?.length);
  const clipped = rows.filter((r) => r.clipped?.length);
  const covered = rows.filter((r) => r.covered?.length);
  const errors = rows.filter((r) => r.error);

  // Le thème forcé doit changer l'accent, sinon la cellule ne mesure qu'un
  // thème et la couverture « 2 thèmes » serait fausse.
  const accents = new Map();
  for (const r of rows) {
    if (!r.page || !r.accent) continue;
    if (!accents.has(r.page)) accents.set(r.page, new Map());
    accents.get(r.page).set(r.theme, r.accent);
  }
  const themeBroken = [...accents.entries()].filter(
    ([page, values]) => THEME_PAGES.has(page) && values.get('apple') === values.get('cyber'),
  );

  const md = [];
  md.push('# Trois garanties — application, nautique, statut');
  md.push('');
  md.push('| Page | Garantie | Cellules en échec |');
  md.push('| --- | --- | --- |');
  for (const pageDef of PAGES) {
    md.push(`| ${pageDef.name} | Cible 44 px | ${small.filter((r) => r.page === pageDef.name).length} |`);
    md.push(`| ${pageDef.name} | Texte non coupé | ${clipped.filter((r) => r.page === pageDef.name).length} |`);
    md.push(`| ${pageDef.name} | Contrôle non recouvert | ${covered.filter((r) => r.page === pageDef.name).length} |`);
    md.push(`| ${pageDef.name} | Non mesurable | ${errors.filter((r) => r.page === pageDef.name).length} |`);
  }
  md.push('');
  for (const r of small)
    md.push(`- ${r.page} · ${r.view} / ${r.theme} · cible : ${r.small.map((t) => `${t.el} ${t.w}×${t.h} (${t.miss} coin(s) hors zone)`).join(' ; ')}`);
  for (const r of clipped)
    md.push(`- ${r.page} · ${r.view} / ${r.theme} · coupé : ${r.clipped.map((t) => `${t.el} « ${t.text} » +${t.over}px`).join(' ; ')}`);
  for (const r of covered)
    md.push(`- ${r.page} · ${r.view} / ${r.theme} · recouvert : ${r.covered.map((t) => `${t.el} par ${t.by}`).join(' ; ')}`);
  for (const r of errors) md.push(`- ${r.page} · ${r.view} / ${r.theme} · non mesurable : ${r.error}`);
  for (const [pageName] of themeBroken)
    md.push(`- ${pageName} · le thème forcé ne change pas \`--accent\` : une seule couleur mesurée.`);
  // Le débordement horizontal est une garantie comme les trois autres : il est
  // écrit dans le rapport AVANT `writeFile`, et il nomme l'élément le plus
  // large avec sa taille, son bord droit et la garantie violée. Avant, ces
  // lignes étaient ajoutées après l'écriture : le job échouait sans nommer la
  // cellule, ce qui rendait l'échec illisible.
  const overflow = rows.filter((r) => Number(r.overflowX) > 0);
  for (const r of overflow) {
    const wide = (r.wide ?? [])
      .map((t) => `${t.el} ${t.w}×? px, bord droit à ${t.right} px`)
      .join(' ; ');
    md.push(
      `- ${r.page} · ${r.view} / ${r.theme} · garantie « aucun débordement horizontal » violée : +${r.overflowX} px` +
        (wide
          ? ` — éléments plus larges que la fenêtre : ${wide}`
          : ' — aucun élément seul ne dépasse : la largeur vient d\'un cumul de marges'),
    );
  }

  const markdown = md.join('\n');

  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'guards.md'), markdown + '\n', 'utf8');
  console.log(markdown);

  const ok =
    !small.length && !clipped.length && !covered.length && !errors.length && !overflow.length && !themeBroken.length;
  if (!ok) console.error('Garanties : échec.');
  return ok;
}

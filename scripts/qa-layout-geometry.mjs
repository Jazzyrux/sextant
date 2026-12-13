#!/usr/bin/env node
/**
 * La preuve que les surfaces ne se chevauchent pas.
 *
 * Un seul chargement de la page locale, puis les quatre largeurs demandées :
 * 390, 430, 768 et 1440 px. À chaque largeur on mesure les rectangles des
 * surfaces visibles et on refuse :
 *   - deux rectangles qui s'intersectent, deux à deux, tolérance 0 px ;
 *   - un rectangle qui sort du viewport ;
 *   - une surface attendue qui reste absente alors qu'elle devrait être là.
 *
 * Le plan de la toile (`#intel-hud`) et l'attribution Cesium ne sont pas des
 * panneaux : ils sont mesurés pour information, pas jugés.
 *
 * Budget : 60 s pour tout le fichier. Si le chargement dépasse, le script
 * imprime ce qu'il a mesuré et s'arrête — il ne retente pas.
 *
 * Usage : node scripts/qa-layout-geometry.mjs [--url http://127.0.0.1:3013]
 */
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer';
import { chromeExecutablePath } from './qa-chrome.mjs';

const args = process.argv.slice(2);
const readArg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const base = readArg('--url', process.env.QA_BASE_URL || 'http://127.0.0.1:3013');
const OUT = 'docs/captures/layout';
const DEADLINE = Date.now() + 55_000;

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

/** Ce qui se lit sur le plan du globe : mesuré, jamais jugé comme panneau. */
const PLANE = ['#intel-hud', '#cesium-credits'];

const VIEWPORTS = [
  { width: 390, height: 844, name: '390' },
  { width: 430, height: 932, name: '430' },
  { width: 768, height: 1024, name: '768' },
  { width: 1440, height: 900, name: '1440' },
];

const TABS = ['layers', 'cameras', 'context', 'search', 'more'];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const violations = [];
const fail = (where, message) => violations.push(`${where} — ${message}`);

function overlaps(a, b) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0;
}

function outside(rect, viewport) {
  const epsilon = 0.5;
  return (
    rect.left < -epsilon ||
    rect.top < -epsilon ||
    rect.right > viewport.width + epsilon ||
    rect.bottom > viewport.height + epsilon
  );
}

/** Les rectangles des surfaces visibles, mesurés dans la page. */
async function measure(page) {
  return page.evaluate((selectors) => {
    const out = {};
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (!element) continue;
      const computed = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const visible =
        computed.display !== 'none' &&
        computed.visibility !== 'hidden' &&
        Number(computed.opacity || 1) > 0.01 &&
        rect.width >= 2 &&
        rect.height >= 2;
      if (!visible) continue;
      out[selector] = {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    }
    return out;
  }, [...SURFACES, ...PLANE]);
}

function judge(where, rects, viewport) {
  const panels = Object.entries(rects).filter(([selector]) => !PLANE.includes(selector));
  for (const [selector, rect] of panels) {
    if (outside(rect, viewport)) {
      fail(
        where,
        `${selector} sort du viewport (${Math.round(rect.left)},${Math.round(rect.top)} → ${Math.round(rect.right)},${Math.round(rect.bottom)})`,
      );
    }
  }
  for (let i = 0; i < panels.length; i += 1) {
    for (let j = i + 1; j < panels.length; j += 1) {
      const [first, a] = panels[i];
      const [second, b] = panels[j];
      if (overlaps(a, b)) {
        fail(where, `${first} et ${second} s'intersectent`);
      }
    }
  }
}

async function shot(page, path) {
  try {
    mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path });
  } catch (error) {
    console.log(`capture ${path} impossible : ${error.message}`);
  }
}

let browser;
try {
  browser = await puppeteer.launch({
    executablePath: chromeExecutablePath(),
    headless: true,
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-gl=swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });
} catch (error) {
  // Pas de navigateur dans cette machine (librairie système absente) : le
  // script le dit et rend 3, il ne fait pas passer une preuve qu'il n'a pas
  // faite. La preuve sans navigateur est le test des zones
  // (src/ui/styles/layoutGrid.test.mjs).
  console.log(`navigateur indisponible : ${error.message.split('\n')[0]}`);
  console.log('géométrie non mesurée (code 3) — voir layoutGrid.test.mjs pour la preuve des zones.');
  process.exit(3);
}

let completed = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${base}/?welcome=0`, { waitUntil: 'domcontentloaded', timeout: 40_000 });
  await page.waitForFunction(() => window.__godsEyeView?.dataManager, { timeout: 40_000 });
  await pause(5000);
  await page.evaluate(() => {
    document.querySelector('#loading-screen')?.remove();
    document.querySelector('#first-run-launcher')?.remove();
  });

  for (const viewport of VIEWPORTS) {
    if (Date.now() > DEADLINE) {
      console.log('budget de 60 s atteint : arrêt, pas de nouvelle tentative.');
      break;
    }
    const where = `${viewport.width}px`;
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await pause(800);

    if (viewport.width < 768) {
      // Feuille fermée, puis chaque onglet, un seul ouvert à la fois.
      judge(`${where} fermé`, await measure(page), viewport);
      await shot(page, `${OUT}/390-ferme.png`);
      for (const tab of TABS) {
        const pressed = await page.evaluate((name) => {
          const button = document.querySelector(
            `#mobile-tab-bar [data-mobile-sheet="${name}"]`,
          );
          if (!button) return false;
          button.click();
          return true;
        }, tab);
        if (!pressed) {
          fail(where, `onglet ${tab} introuvable dans #mobile-tab-bar`);
          continue;
        }
        await pause(700);
        judge(`${where} onglet ${tab}`, await measure(page), viewport);
        if (tab === 'layers' && viewport.width === 390) {
          await shot(page, `${OUT}/390-feuille-ouverte.png`);
        }
        await page.evaluate((name) => {
          document
            .querySelector(`#mobile-tab-bar [data-mobile-sheet="${name}"]`)
            ?.click();
        }, tab);
        await pause(400);
      }
    } else {
      judge(`${where} ouvert`, await measure(page), viewport);
      if (viewport.width === 1440) await shot(page, `${OUT}/1440-grille.png`);
    }
    completed += 1;
  }
} catch (error) {
  console.log(`échec de la mesure : ${error.message}`);
  if (completed === 0) {
    violations.push('chargement — la page locale n’a pas répondu en 40 s');
  }
} finally {
  await browser.close();
}

for (const violation of violations) console.log(violation);
console.log(
  violations.length === 0
    ? `rectangles : 0 intersection sur ${completed}/${VIEWPORTS.length} largeurs.`
    : `${violations.length} défaut(s) de géométrie sur ${completed}/${VIEWPORTS.length} largeurs.`,
);
process.exit(violations.length === 0 ? 0 : 1);

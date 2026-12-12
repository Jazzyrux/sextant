#!/usr/bin/env node
/**
 * L'empreinte du globe : la preuve qu'une feuille de style ne l'a pas touché.
 *
 * Deux empreintes, dans un seul fichier JSON :
 *   - `styles`   : le rectangle et le style calculé d'un jeu d'éléments fixes de
 *                  la page (coquille, rails, dock, barre de question, titres,
 *                  listes, boutons, liens, petites lignes) ;
 *   - `canvas`   : le rendu du globe, mesuré dans des conditions reproductibles.
 *
 * Le globe n'est pas comparé « à l'œil » : l'imagerie, le ciel, le soleil et
 * l'atmosphère sont retirés, l'horloge est figée et la caméra est posée à une
 * vue fixe. Ce qui reste est le fond de globe de la page, que le préflight
 * d'une feuille de style peut déplacer (taille, couleur, filtres, transformations
 * CSS). Le SHA-256 des pixels de la toile est alors comparable d'un build à
 * l'autre, sur la même machine.
 *
 * Usage :
 *   node scripts/qa-globe-fingerprint.mjs --url http://127.0.0.1:4173 \
 *     --out docs/captures/globe-empreinte-avant.json
 *
 * Sans `--out`, le script imprime seulement les deux empreintes.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer';
import { chromeExecutablePath } from './qa-chrome.mjs';

const args = process.argv.slice(2);
const readArg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const base = new URL(
  readArg('--url') || process.env.QA_BASE_URL || 'http://127.0.0.1:4173',
);
base.searchParams.set('welcome', '0');
const out = readArg('--out', null);
const WIDTH = 1440;
const HEIGHT = 900;

/** Les propriétés qui décident du rendu d'un élément, lues une fois chacune. */
const STYLE_PROPERTIES = [
  'display',
  'position',
  'box-sizing',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-top-color',
  'border-radius',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'text-transform',
  'text-decoration-line',
  'list-style-type',
  'color',
  'background-color',
  'opacity',
  'overflow-x',
  'transform',
  'filter',
];

/** Les éléments de la page qui ne bougent pas d'une seconde à l'autre. */
const SELECTORS = [
  'body',
  'html',
  '#cesiumContainer',
  '.cesium-widget',
  '.cesium-widget canvas',
  '#title-bar',
  '#style-indicator',
  '#top-center-actions',
  '#status-chips',
  '#command-dock',
  '#left-panel-stack',
  '#right-context-rail',
  '#business-chat',
  '#business-chat input',
  '#business-chat button',
  '#toast',
  'h1',
  'h2',
  'p',
  'ul',
  'li',
  'a',
  'small',
  'strong',
  'button',
  'input',
];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Le JSON canonique : mêmes clés, même ordre, d'où un hash stable. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value ?? null);
}

const browser = await puppeteer.launch({
  executablePath: chromeExecutablePath(),
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__godsEyeView?.viewer, {
    timeout: 120_000,
  });
  // Le globe charge ses tuiles et ses primitives : on attend qu'il se pose.
  await page.waitForFunction(
    () => window.__godsEyeView?.dataManager?.layers?.size > 0,
    { timeout: 120_000 },
  );
  await pause(6000);

  const styles = await page.evaluate(
    ({ selectors, properties }) => {
      const round = (value) => Math.round(value);
      const read = (element) => {
        const rect = element.getBoundingClientRect();
        const computed = getComputedStyle(element);
        const style = {};
        for (const property of properties) style[property] = computed.getPropertyValue(property);
        return {
          rect: [
            round(rect.x),
            round(rect.y),
            round(rect.width),
            round(rect.height),
          ],
          style,
        };
      };
      const report = {};
      for (const selector of selectors) {
        const element = document.querySelector(selector);
        report[selector] = element ? read(element) : null;
      }
      return report;
    },
    { selectors: SELECTORS, properties: STYLE_PROPERTIES },
  );

  // Le rendu du globe, dans des conditions qui ne dépendent plus du réseau.
  const frozen = await page.evaluate(async () => {
    const app = window.__godsEyeView;
    const viewer = app.viewer;
    // La page n'expose pas `window.Cesium` : les classes se prennent sur des
    // instances vivantes, comme les autres gates de ce dépôt.
    const Cartesian3 = viewer.camera.position.constructor;
    const Color = viewer.scene.backgroundColor.constructor;
    const JulianDate = viewer.clock.currentTime.constructor;
    viewer.clock.shouldAnimate = false;
    viewer.clock.currentTime = JulianDate.fromIso8601('2026-12-12T12:00:00Z');
    const scene = viewer.scene;
    scene.globe.imageryLayers.removeAll();
    scene.globe.baseColor = Color.fromCssColorString('#101418');
    scene.globe.showGroundAtmosphere = false;
    scene.globe.enableLighting = false;
    scene.skyBox.show = false;
    scene.sun.show = false;
    scene.moon.show = false;
    scene.skyAtmosphere.show = false;
    scene.fog.enabled = false;
    scene.backgroundColor = Color.BLACK;
    scene.requestRenderMode = false;
    viewer.camera.setView({
      destination: Cartesian3.fromDegrees(2.35, 48.85, 20_000_000),
      orientation: {
        heading: 0,
        pitch: -Math.PI / 2,
        roll: 0,
      },
    });
    // Trois images : la caméra, puis le fond, puis la stabilisation.
    for (let frame = 0; frame < 3; frame += 1) {
      scene.render();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const canvas = scene.canvas;
    const rect = canvas.getBoundingClientRect();
    return {
      width: canvas.width,
      height: canvas.height,
      css: [Math.round(rect.width), Math.round(rect.height)],
      drawingBuffer: [canvas.clientWidth, canvas.clientHeight],
    };
  });
  await pause(500);

  const shot = await page.screenshot({
    clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
    encoding: 'binary',
  });

  const fingerprint = {
    viewport: [WIDTH, HEIGHT],
    canvas: { ...frozen, pixels: sha256(shot) },
    styles,
  };
  const digest = sha256(canonical(fingerprint));
  if (out) {
    writeFileSync(
      out,
      `${JSON.stringify({ fingerprint, sha256: digest }, null, 2)}\n`,
    );
  }
  console.log(`globe sha256 ${digest}`);
  console.log(`canvas ${frozen.width}×${frozen.height} px, pixels ${fingerprint.canvas.pixels}`);
} finally {
  await browser.close();
}

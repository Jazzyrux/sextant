#!/usr/bin/env node
/**
 * Mesure de géométrie du front, reproductible en CI.
 *
 * Aucune impression, aucun `!important` : le script ouvre le build réel dans
 * Chrome, à quatre tailles, et compte ce qui est cassé. Il rend un rapport
 * JSON et Markdown et des captures. Il n'échoue que si la page ne se charge
 * pas : la porte qui bloque reste `.github/workflows/ci.yml`.
 *
 *   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
 *   QA_BASE_URL=http://127.0.0.1:4173 node scripts/qa-front-geometry.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import puppeteer from 'puppeteer';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = (process.env.QA_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const outDir = path.resolve(repoRoot, process.env.QA_SHOTS_DIR || 'qa-shots/front-geometry');
const pageUrl = `${baseUrl}/?welcome=0`;
const VIEWPORTS = [
  { width: 390, height: 844, name: 'phone-390' },
  { width: 424, height: 900, name: 'phone-424' },
  { width: 768, height: 1024, name: 'tablet-768' },
  { width: 1440, height: 900, name: 'desktop-1440' },
];
const GLOBE_ACTIONS = [
  '#clear-selected-layers',
  '#share-btn',
  '#tilt-map-view',
  '#north-up-view',
  '#reset-globe-view',
];
const DEAD_APPLE_SELECTORS = ['.ls-tabs', '.live-sources-search'];

fs.mkdirSync(outDir, { recursive: true });

function appleThemeFiles() {
  const dir = path.join(repoRoot, 'src', 'ui', 'styles', 'theme');
  if (!fs.existsSync(dir)) return [];
  const walk = (folder) =>
    fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) return walk(full);
      return /\.css$/.test(entry.name) ? [full] : [];
    });
  return walk(dir);
}

/** Selecteurs morts : le thème Apple vise des classes qui n'existent plus. */
function deadThemeSelectors() {
  const hits = [];
  for (const file of appleThemeFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const selector of DEAD_APPLE_SELECTORS) {
      if (!text.includes(selector)) continue;
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        if (line.includes(selector))
          hits.push({
            file: path.relative(repoRoot, file),
            line: index + 1,
            selector,
            text: line.trim(),
          });
      });
    }
  }
  return hits;
}

function overlapArea(a, b) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? Math.round(width * height) : 0;
}

async function measure(page) {
  return page.evaluate(
    ({ globeActions, overlapSource }) => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const overlap = new Function(`return ${overlapSource}`)();
      const painted = (el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return (
          r.width > 0.5 &&
          r.height > 0.5 &&
          s.display !== 'none' &&
          s.visibility !== 'hidden' &&
          Number(s.opacity) > 0.01
        );
      };

      const glyphs = [...document.querySelectorAll('.material-symbols-outlined')].map((el) => ({
        text: el.textContent.trim().slice(0, 32),
        width: Math.round(el.getBoundingClientRect().width * 100) / 100,
      }));
      const zeroGlyphs = glyphs.filter((g) => g.width === 0);

      const closedDialogs = [...document.querySelectorAll('dialog:not([open])')]
        .filter(painted)
        .map((el) => ({ id: el.id || null, className: el.className || null, ...rect(el) }));

      const credit = document.querySelector('#cesium-credits');
      let creditCovered = null;
      if (credit && painted(credit)) {
        const r = rect(credit);
        const points = [
          [r.left + r.width / 2, r.top + r.height / 2],
          [r.left + 4, r.top + r.height / 2],
          [r.right - 4, r.top + r.height / 2],
        ].filter(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight);
        const covered = points.filter(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return !hit || !(hit === credit || credit.contains(hit));
        });
        creditCovered = { points: points.length, covered: covered.length, ...r };
      }

      const voice = document.querySelector('#gev-voice-button');
      const entry = document.querySelector('.bib-entree');
      const voiceOverEntry =
        voice && entry && painted(voice) && painted(entry)
          ? overlap(rect(voice), rect(entry))
          : 0;

      const row = globeActions
        .map((selector) => document.querySelector(selector))
        .filter((el) => el && painted(el));
      let globeRowOverField = 0;
      let globeRowBox = null;
      if (row.length) {
        const boxes = row.map(rect);
        globeRowBox = {
          left: Math.min(...boxes.map((b) => b.left)),
          top: Math.min(...boxes.map((b) => b.top)),
          right: Math.max(...boxes.map((b) => b.right)),
          bottom: Math.max(...boxes.map((b) => b.bottom)),
        };
        globeRowBox.width = globeRowBox.right - globeRowBox.left;
        globeRowBox.height = globeRowBox.bottom - globeRowBox.top;
        const fields = [...document.querySelectorAll('input, textarea, select, [contenteditable="true"]')]
          .filter(painted)
          .map(rect);
        globeRowOverField = fields.reduce((max, field) => Math.max(max, overlap(globeRowBox, field)), 0);
      }

      return {
        theme: {
          bodyClasses: document.body.className,
          dataTheme: document.body.getAttribute('data-theme'),
        },
        glyphs: { total: glyphs.length, zero: zeroGlyphs.length, sample: zeroGlyphs.slice(0, 3) },
        closedDialogs,
        creditCovered,
        voiceOverEntry,
        globeRow: { buttons: row.length, box: globeRowBox, overFieldArea: globeRowOverField },
        horizontalOverflow: document.documentElement.scrollWidth - innerWidth,
        errors: [],
      };
    },
    { globeActions: GLOBE_ACTIONS, overlapSource: overlapArea.toString() },
  );
}

function summarise(viewport, data) {
  const lines = [];
  const push = (ok, label, detail) => lines.push({ ok, label, detail, viewport: viewport.name });
  push(data.glyphs.zero === 0, 'E01 glyphes 0 px', `${data.glyphs.zero}/${data.glyphs.total}`);
  push(data.closedDialogs.length === 0, 'E06 dialogues fermés peints', String(data.closedDialogs.length));
  push(
    data.globeRow.overFieldArea === 0,
    'E07 actions globe sur un champ',
    `${data.globeRow.overFieldArea} px²`,
  );
  push(data.voiceOverEntry === 0, 'E08 bouton vocal sur .bib-entree', `${data.voiceOverEntry} px²`);
  push(
    data.creditCovered === null || data.creditCovered.covered === 0,
    'E09 crédit recouvert',
    data.creditCovered === null ? 'crédit absent' : `${data.creditCovered.covered}/${data.creditCovered.points} points`,
  );
  push(data.horizontalOverflow <= 0, 'débordement horizontal', `${data.horizontalOverflow} px`);
  return lines;
}

async function main() {
  const dead = deadThemeSelectors();
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const results = [];
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(45_000);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const entry = { viewport, data: null, error: null };
      try {
        await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page
          .waitForFunction(() => document.querySelectorAll('button').length > 20, { timeout: 45_000 })
          .catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        entry.data = await measure(page);
        await page.screenshot({
          path: path.join(outDir, `${viewport.name}.png`),
          captureBeyondViewport: false,
        });
      } catch (error) {
        entry.error = String(error && error.message ? error.message : error);
      }
      results.push(entry);
    }
  } finally {
    await browser.close();
  }

  const failedLoad = results.filter((r) => !r.data);
  const checks = results.flatMap((r) => (r.data ? summarise(r.viewport, r.data) : []));
  const failing = checks.filter((c) => !c.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    url: pageUrl,
    viewports: VIEWPORTS.map((v) => `${v.width}x${v.height}`),
    deadThemeSelectors: dead,
    results,
    checks,
    failing: failing.length,
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));

  const md = [];
  md.push('# Géométrie du front — mesures');
  md.push('');
  md.push(`- URL : ${pageUrl}`);
  md.push(`- Passage : ${report.generatedAt}`);
  md.push(`- Vues : ${report.viewports.join(', ')}`);
  md.push(`- Échecs : ${failing.length}`);
  md.push('');
  md.push('| Vue | Contrôle | OK | Mesure |');
  md.push('| --- | --- | --- | --- |');
  for (const check of checks)
    md.push(`| ${check.viewport} | ${check.label} | ${check.ok ? 'oui' : 'NON'} | ${check.detail} |`);
  md.push('');
  md.push('## E10 sélecteurs morts du thème Apple');
  md.push('');
  if (!dead.length) md.push('Aucun sélecteur `.ls-tabs` ou `.live-sources-search`.');
  for (const hit of dead) md.push(`- \`${hit.file}:${hit.line}\` — \`${hit.text}\``);
  md.push('');
  md.push('## Détail par vue');
  for (const r of results) {
    md.push(`### ${r.viewport.name} (${r.viewport.width}×${r.viewport.height})`);
    if (r.error) {
      md.push(`- Erreur de mesure : ${r.error}`);
      continue;
    }
    md.push(`- Thème mesuré : classes \`${r.data.theme.bodyClasses}\`, data-theme \`${r.data.theme.dataTheme}\``);
    md.push(`- Glyphes : ${r.data.glyphs.total}, à 0 px : ${r.data.glyphs.zero}`);
    md.push(`- Dialogues fermés peints : ${r.data.closedDialogs.length}`);
    md.push(`- Crédit : ${r.data.creditCovered ? `${r.data.creditCovered.covered}/${r.data.creditCovered.points} points recouverts` : 'absent'}`);
    md.push(`- Bouton vocal sur champ : ${r.data.voiceOverEntry} px²`);
    md.push(`- Rangée globe : ${r.data.globeRow.buttons} boutons, ${r.data.globeRow.overFieldArea} px² sur un champ`);
    md.push(`- Débordement horizontal : ${r.data.horizontalOverflow} px`);
  }
  const markdown = md.join('\n');
  fs.writeFileSync(path.join(outDir, 'report.md'), markdown);
  console.log(markdown);

  if (failedLoad.length === VIEWPORTS.length) {
    console.error('Aucune vue n’a pu être mesurée : le build ne se charge pas.');
    process.exit(1);
  }
}

await main();

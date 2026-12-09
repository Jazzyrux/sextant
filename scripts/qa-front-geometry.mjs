#!/usr/bin/env node
/**
 * Mesure de géométrie du front : 8 vues × 2 thèmes, sur le build réel.
 *
 * Le thème se force par `data-ui-theme` sur <html> (pas de `data-theme` ici).
 * Une cellule qui ne peut pas être affichée se déclare « non mesurable » avec
 * sa raison. Le script n'échoue que si aucune cellule ne se charge.
 *
 *   npm run build && npx vite preview --host 127.0.0.1 --port 4173
 *   QA_BASE_URL=http://127.0.0.1:4173 node scripts/qa-front-geometry.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.QA_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const outDir = path.resolve(root, process.env.QA_SHOTS_DIR || 'qa-shots/front-geometry');
const url = `${base}/?welcome=0`;

const VIEWPORTS = [
  { name: 'phone-360', width: 360, height: 640, touch: true },
  { name: 'phone-390', width: 390, height: 844, touch: true },
  { name: 'phone-424', width: 424, height: 900, touch: true },
  { name: 'tablet-768', width: 768, height: 1024, touch: true },
  { name: 'tablet-1024', width: 1024, height: 768, touch: true },
  { name: 'desktop-1280', width: 1280, height: 800, touch: false },
  { name: 'desktop-1440', width: 1440, height: 900, touch: false },
  { name: 'desktop-1920', width: 1920, height: 1080, touch: false },
];
const THEMES = [
  { name: 'apple', attr: null },
  { name: 'cyber', attr: 'cyber' },
];
const DEAD_SELECTORS = ['.ls-tabs', '.live-sources-search', '.bib-entree'];

fs.mkdirSync(outDir, { recursive: true });

function themeFiles() {
  const dir = path.join(root, 'src/ui/styles/theme');
  if (!fs.existsSync(dir)) return [];
  const walk = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(d, e.name);
      return e.isDirectory() ? walk(full) : /\.css$/.test(e.name) ? [full] : [];
    });
  return walk(dir);
}

function deadSelectors() {
  return themeFiles().flatMap((file) =>
    fs.readFileSync(file, 'utf8').split('\n').flatMap((line, i) =>
      DEAD_SELECTORS.filter((s) => line.includes(s)).map((s) => ({
        file: path.relative(root, file),
        line: i + 1,
        selector: s,
        text: line.trim(),
      })),
    ),
  );
}

function probe(page) {
  return page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height }; };
    const cs = (el) => getComputedStyle(el);
    const round = (v) => Math.round(v * 100) / 100;
    const painted = (el) => {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      const s = cs(el);
      return b.width > 0.5 && b.height > 0.5 && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.01;
    };
    const rendered = (el) => el.getClientRects().length > 0 && cs(el).display !== 'none' && cs(el).visibility !== 'hidden';
    const name = (el) => (el.id && `#${el.id}`) || (typeof el.className === 'string' && el.className.trim().split(/\s+/)[0]) || el.tagName.toLowerCase();
    const rgba = (v) => { const m = /^rgba?\(([^)]+)\)$/.exec(v || ''); if (!m) return null; const [rr, gg, bb, aa = '1'] = m[1].split(',').map(Number); return { r: rr, g: gg, b: bb, a: aa }; };
    const lum = (c) => { const f = (x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = (a, b) => round((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05));

    const glyphs = [...document.querySelectorAll('.material-symbols-outlined')].filter(rendered).map((el) => {
      const b = el.getBoundingClientRect();
      return { w: b.width, h: b.height };
    });
    const credit = document.querySelector('#cesium-credits');
    const dock = document.querySelector('#command-dock');
    let creditInfo = null;
    if (credit && painted(credit)) {
      const b = r(credit);
      const pts = [[b.left + b.width / 2, b.top + b.height / 2], [b.left + 4, b.top + b.height / 2], [b.right - 4, b.top + b.height / 2]]
        .filter(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight);
      const blocked = pts.map(([x, y]) => { const hit = document.elementFromPoint(x, y); return !hit || hit === credit || credit.contains(hit) ? null : name(hit); }).filter(Boolean);
      const link = credit.querySelector('a') || credit;
      const fg = rgba(cs(link).color);
      const bg = rgba(cs(credit).backgroundColor);
      const body = rgba(cs(document.body).backgroundColor) || { r: 11, g: 20, b: 32, a: 1 };
      const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a) });
      const base = bg && bg.a < 1 ? mix(bg, body) : bg;
      creditInfo = {
        rect: b,
        points: pts.length,
        blocked: blocked.length,
        by: [...new Set(blocked)],
        inViewport: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
        fontSize: round(parseFloat(cs(credit).fontSize)),
        contrast: fg && base ? ratio(fg.a < 1 ? mix(fg, base) : fg, base) : null,
        dockOverlap: dock && painted(dock)
          ? Math.max(0, Math.round((Math.min(b.right, r(dock).right) - Math.max(b.left, r(dock).left)) * (Math.min(b.bottom, r(dock).bottom) - Math.max(b.top, r(dock).top))))
          : 0,
      };
    }
    const controls = [...document.querySelectorAll('button, [role="button"], a[href], input, select, textarea, summary')].filter(painted);
    const occluded = [];
    const small = [];
    for (const el of controls) {
      const b = r(el);
      const x = b.left + b.width / 2;
      const y = b.top + b.height / 2;
      if (Math.min(b.width, b.height) < 44) small.push({ el: name(el), w: round(b.width), h: round(b.height) });
      if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
      occluded.push({ el: name(el), by: name(hit) });
    }
    const clipped = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!rendered(el) || el.children.length) continue;
      const s = cs(el);
      if (s.textOverflow !== 'ellipsis' && s.overflowX !== 'hidden' && s.overflow !== 'hidden') continue;
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        clipped.push({ el: name(el), text: (el.textContent || '').trim().slice(0, 40), px: el.scrollWidth - el.clientWidth });
    }
    return {
      theme: {
        uiTheme: document.documentElement.getAttribute('data-ui-theme'),
        dataTheme: document.documentElement.getAttribute('data-theme'),
        accent: cs(document.documentElement).getPropertyValue('--accent').trim(),
        colorScheme: cs(document.documentElement).colorScheme,
        coarse: matchMedia('(pointer: coarse)').matches,
      },
      glyphs: { rendered: glyphs.length, noAdvance: glyphs.filter((g) => g.w === 0 && g.h > 0).length },
      closedDialogs: [...document.querySelectorAll('dialog:not([open])')].filter(painted).length,
      credit: creditInfo,
      dock: dock && painted(dock) ? r(dock) : null,
      occluded: { checked: controls.length, list: occluded.slice(0, 4), count: occluded.length },
      small: { applicable: matchMedia('(pointer: coarse)').matches, count: small.length, list: small.slice(0, 4) },
      clipped: { count: clipped.length, list: clipped.slice(0, 4) },
      overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

async function main() {
  const dead = deadSelectors();
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const cells = [];
  try {
    for (const theme of THEMES) {
      for (const vp of VIEWPORTS) {
        const page = await browser.newPage();
        page.setDefaultTimeout(45_000);
        const cell = { theme: theme.name, vp, data: null, error: null };
        try {
          await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.touch, hasTouch: vp.touch, deviceScaleFactor: 1 });
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
          await page.waitForFunction(() => document.querySelectorAll('button').length > 20, { timeout: 45_000 }).catch(() => {});
          await page.evaluate((attr) => attr ? document.documentElement.setAttribute('data-ui-theme', attr) : document.documentElement.removeAttribute('data-ui-theme'), theme.attr);
          await new Promise((res) => setTimeout(res, 1200));
          cell.data = await probe(page);
          await page.screenshot({ path: path.join(outDir, `${vp.name}-${theme.name}.png`), captureBeyondViewport: false });
        } catch (error) {
          cell.error = String(error?.message || error);
        }
        await page.close();
        cells.push(cell);
      }
    }
  } finally {
    await browser.close();
  }

  const at = (theme) => cells.find((c) => c.theme === theme && c.vp.name === 'desktop-1440')?.data;
  const apple = at('apple');
  const cyber = at('cyber');
  const themeApplied = { apple: Boolean(apple), cyber: Boolean(cyber && apple && cyber.theme.accent !== apple.theme.accent) };

  const rows = cells.map((c) => {
    const reason = c.error
      ? `erreur : ${c.error}`
      : c.theme === 'cyber' && !themeApplied.cyber
        ? '`data-ui-theme="cyber"` ne change pas --accent'
        : null;
    const d = c.data;
    return {
      vp: `${c.vp.width}×${c.vp.height}`,
      name: c.vp.name,
      theme: c.theme,
      ok: !reason,
      reason,
      glyphs: d ? `${d.glyphs.noAdvance}/${d.glyphs.rendered}` : '—',
      dialogs: d?.closedDialogs ?? '—',
      credit: d ? (d.credit ? `${d.credit.blocked}/${d.credit.points}` : 'absent') : '—',
      creditBy: d?.credit?.by.join(', ') || '',
      creditIn: d?.credit?.inViewport ?? '—',
      contrast: d?.credit?.contrast ?? '—',
      overlap: d?.credit?.dockOverlap ?? '—',
      occluded: d ? `${d.occluded.count}/${d.occluded.checked}` : '—',
      occludedList: d?.occluded.list || [],
      small: d ? (d.small.applicable ? String(d.small.count) : `pointeur fin (${d.small.count})`) : '—',
      smallList: d?.small.list || [],
      clipped: d?.clipped.count ?? '—',
      clippedList: d?.clipped.list || [],
      overflowX: d?.overflowX ?? '—',
      dock: d?.dock ?? null,
      raw: d,
    };
  });

  const num = (v) => Number(String(v).split('/')[0].replace(/\D/g, '') || 0);
  const bad = rows.filter((r) => !r.ok || num(r.glyphs) || num(r.dialogs) || (r.credit !== 'absent' && num(r.credit)) || num(r.occluded) || (r.small !== '—' && !String(r.small).startsWith('pointeur') && num(r.small)) || num(r.clipped) || num(r.overflowX));

  const md = [];
  md.push('# Géométrie du front — mesures');
  md.push('');
  md.push(`- URL : ${url}`);
  md.push(`- Passage : ${new Date().toISOString()}`);
  md.push(`- ${VIEWPORTS.length} vues × ${THEMES.length} thèmes = ${rows.length} cellules ; ${bad.length} en échec`);
  md.push(`- Thème forcé par \`data-ui-theme\` : apple=${themeApplied.apple}, cyber=${themeApplied.cyber}`);
  md.push('');
  md.push('| Vue | Thème | État | Glyphes | Dial. | Crédit | Contrôles recouverts | <44 px | Coupé | Débord. X | Accent |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows)
    md.push(`| ${r.vp} | ${r.theme} | ${r.ok ? 'mesuré' : 'non mesurable'} | ${r.glyphs} | ${r.dialogs} | ${r.credit}${r.creditBy ? ` (${r.creditBy})` : ''} | ${r.occluded} | ${r.small} | ${r.clipped} | ${r.overflowX} | ${r.raw?.theme.accent || '—'} |`);
  const skipped = rows.filter((r) => !r.ok);
  if (skipped.length) {
    md.push('');
    md.push('## Non mesurable');
    for (const r of skipped) md.push(`- ${r.vp} / ${r.theme} — ${r.reason}`);
  }
  md.push('');
  md.push('## Mention Cesium (E09)');
  md.push('| Vue | Thème | Points couverts | Par | Visible | Contraste | Dock ∩ crédit |');
  md.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows.filter((x) => x.credit !== 'absent'))
    md.push(`| ${r.vp} | ${r.theme} | ${r.credit} | ${r.creditBy || '—'} | ${r.creditIn} | ${r.contrast}:1 | ${r.overlap} px² |`);
  md.push('');
  md.push('## Détail');
  for (const r of rows) {
    md.push(`### ${r.vp} / ${r.theme}`);
    if (!r.raw) { md.push('- aucune donnée'); continue; }
    md.push(`- \`data-ui-theme\`=${r.raw.theme.uiTheme ?? 'absent'} ; \`data-theme\`=${r.raw.theme.dataTheme ?? 'absent'} ; coarse=${r.raw.theme.coarse} ; accent=${r.raw.theme.accent || '—'} ; color-scheme=${r.raw.theme.colorScheme}`);
    md.push(`- Dock : ${r.dock ? `${Math.round(r.dock.width)}×${Math.round(r.dock.height)} à ${Math.round(r.dock.bottom)} px du bas` : 'absent'}`);
    if (r.raw.credit) md.push(`- Crédit : ${Math.round(r.raw.credit.rect.width)}×${Math.round(r.raw.credit.rect.height)} à ${Math.round(r.raw.credit.rect.bottom)} px du bas, police ${r.raw.credit.fontSize} px, bord bas dans la fenêtre : ${r.raw.credit.inViewport}`);
    if (r.occludedList.length) md.push(`- Recouverts : ${r.occludedList.map((o) => `${o.el} par ${o.by}`).join(' ; ')}`);
    if (r.smallList.length) md.push(`- < 44 px : ${r.smallList.map((t) => `${t.el} ${t.w}×${t.h}`).join(' ; ')}`);
    if (r.clippedList.length) md.push(`- Coupés : ${r.clippedList.map((t) => `${t.el} « ${t.text} » +${t.px}px`).join(' ; ')}`);
  }
  md.push('');
  md.push('## Sélecteurs morts');
  md.push('');
  if (!dead.length) md.push('Aucun.');
  for (const d of dead) md.push(`- \`${d.file}:${d.line}\` — \`${d.text}\``);
  const markdown = md.join('\n');
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ url, themeApplied, dead, cells: rows.map(({ raw, smallList, occludedList, clippedList, ...rest }) => rest) }, null, 2));
  fs.writeFileSync(path.join(outDir, 'report.md'), markdown);
  console.log(markdown);
  if (!rows.some((r) => r.ok)) {
    console.error('Aucune cellule mesurée : le build ne se charge pas.');
    process.exit(1);
  }
}

await main();

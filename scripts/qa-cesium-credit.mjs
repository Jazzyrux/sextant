// Mesure de la mention Cesium : la voir, la lire, ne pas la couvrir.
//
// Trois pieges, corriges ici : le conteneur `#cesium-credits` mesure 22x30
// alors que ses liens font 138 px de large (la boite ne contient pas le
// texte), le fond de `body` est transparent, et le texte de la mention est
// blanc sur le globe. Donc la zone lue est l'union des liens, et le fond est
// la couleur dominante des pixels de cette zone.
//
//   QA_BASE_URL=http://127.0.0.1:4173 node scripts/qa-cesium-credit.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer';

const base = (process.env.QA_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const OUT = path.resolve(process.env.QA_SHOTS_DIR || 'qa-shots/front-geometry');
const VIEWS = [
  [390, 844, true],
  [424, 900, true],
  [768, 1024, true],
  [1440, 900, false],
];
const THEMES = ['apple', 'cyber'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function lin(c) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function lum([r, g, b]) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function rgb(text) {
  const m = String(text).match(/-?[\d.]+/g);
  if (!m) return null;
  return [Number(m[0]), Number(m[1]), Number(m[2])].map((v) => Math.max(0, Math.min(255, Math.round(v))));
}

// Les points testes sont les liens (les lignes de la mention), pas la boite.
function probe() {
  const box = document.getElementById('cesium-credits');
  if (!box) return { present: false };
  const lines = [...box.querySelectorAll('a')];
  const targets = lines.length ? lines : [box];
  const rects = targets.map((el) => el.getBoundingClientRect());
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const points = targets.slice(0, 3).map((el) => {
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    const hit = document.elementFromPoint(x, y);
    const owner = hit ? hit.closest('#cesium-credits') : null;
    return {
      x,
      y,
      w: Math.round(r.width),
      h: Math.round(r.height),
      by: owner ? null : hit ? (hit.id ? `#${hit.id}` : hit.className || hit.tagName) : 'hors fenêtre',
    };
  });
  const style = getComputedStyle(targets[0]);
  return {
    present: true,
    rect: { left, top, width: right - left, height: bottom - top },
    color: style.color,
    fontSize: style.fontSize,
    text: (box.textContent || '').trim().slice(0, 40),
    clipped: targets.some((el) => el.scrollWidth > el.clientWidth + 1),
    points,
  };
}

// Le fond : capture de la zone des liens, decodage canvas, couleur dominante.
async function backdrop(page, rect) {
  const clip = {
    x: Math.max(0, Math.floor(rect.left)),
    y: Math.max(0, Math.floor(rect.top)),
    width: Math.max(1, Math.ceil(rect.width)),
    height: Math.max(1, Math.ceil(rect.height)),
  };
  const png = await page.screenshot({ clip, encoding: 'base64' });
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const bins = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 250) continue;
      const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
      const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      e.n += 1;
      e.r += d[i];
      e.g += d[i + 1];
      e.b += d[i + 2];
      bins.set(k, e);
    }
    let best = null;
    for (const e of bins.values()) if (!best || e.n > best.n) best = e;
    if (!best) return null;
    return { rgb: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)], n: best.n };
  }, png);
}

const rows = [];
const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const [width, height, touch] of VIEWS) {
    for (const theme of THEMES) {
      const page = await browser.newPage();
      await page.setViewport({ width, height, deviceScaleFactor: 1, hasTouch: touch, isMobile: false });
      const row = { view: `${width}×${height}`, theme };
      try {
        await page.goto(`${base}/?welcome=0`, { waitUntil: 'load', timeout: 45000 });
        await page.evaluate((t) => document.documentElement.setAttribute('data-ui-theme', t), theme);
        await wait(2500);
        const p = await page.evaluate(probe);
        if (!p.present) {
          row.state = 'non mesurable';
          row.why = 'aucun #cesium-credits dans le DOM';
        } else {
          const covered = p.points.filter((pt) => pt.by).length;
          const bg = await backdrop(page, p.rect);
          const fg = rgb(p.color);
          row.state = 'mesuré';
          row.covered = `${covered}/${p.points.length}`;
          row.by = p.points.filter((pt) => pt.by).map((pt) => pt.by).join(' ; ') || '—';
          row.font = p.fontSize;
          row.clipped = p.clipped ? 'oui' : 'non';
          row.bg = bg ? `rgb(${bg.rgb.join(',')})` : '—';
          row.contrast = bg && fg ? `${ratio(fg, bg.rgb).toFixed(2)}:1` : 'non mesurable (pixel illisible)';
          row.text = p.text || '(vide)';
          row.points = p.points.map((pt) => `${pt.x},${pt.y} ${pt.w}×${pt.h}`).join(' | ');
        }
        await page.screenshot({ path: path.join(OUT, `credit-${width}x${height}-${theme}.png`) });
      } catch (err) {
        row.state = 'non mesurable';
        row.why = String(err.message || err).slice(0, 120);
      }
      rows.push(row);
      await page.close();
    }
  }
} finally {
  await browser.close();
}

const head =
  '| Vue | Thème | État | Points couverts | Par | Police | Coupé | Fond lu | Contraste |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |';
const body = rows
  .map((r) =>
    r.state === 'mesuré'
      ? `| ${r.view} | ${r.theme} | mesuré | ${r.covered} | ${r.by} | ${r.font} | ${r.clipped} | ${r.bg} | ${r.contrast} |`
      : `| ${r.view} | ${r.theme} | non mesurable | — | ${r.why} | — | — | — | — |`,
  )
  .join('\n');
const detail = rows
  .filter((r) => r.state === 'mesuré')
  .map((r) => `- ${r.view} / ${r.theme} : texte « ${r.text} » ; points ${r.points}`)
  .join('\n');
const md = `# Mention Cesium — pixels, pas composition\n\n${head}\n${body}\n\n${detail}\n`;

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'credit.md'), md, 'utf8');
console.log(md);

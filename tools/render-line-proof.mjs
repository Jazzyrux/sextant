#!/usr/bin/env node
/**
 * Preuve à l'œil des couches linéaires, sur un globe Cesium.
 *
 * Le script dessine les relevés du dépôt — canaux, rivières, lacs — avec les
 * mêmes couleurs de famille et la même épaisseur selon le zoom que
 * `src/layers/worldFeeds/lines.js`. Il prend une capture à 1440 px et une à
 * 390 px pour trois cas connus : le canal de Suez, le canal de Panama et le
 * lac Léman. Aucune donnée n'est simplifiée : chaque objet est dessiné avec
 * tous ses sommets.
 *
 *   node tools/render-line-proof.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CESIUM_ROOT = join(ROOT, 'node_modules/cesium/Build/Cesium');
const OUT = join(ROOT, 'docs/captures');
const PORT = Number(process.env.PORT) || 4317;

const VIEWS = Object.freeze([
  { slug: 'suez', layer: 'canals', match: /suez|السويس/i, title: 'Canal de Suez' },
  { slug: 'panama', layer: 'canals', match: /panam/i, title: 'Canal de Panama' },
  { slug: 'leman', layer: 'lakes', match: /geneva/i, title: 'Lac Léman' },
]);

function layer(id) {
  const path = join(ROOT, 'public/data/layers', `${id}.json`);
  if (!existsSync(path)) throw new Error(`relevé absent : ${path}`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function pickFeature(payload, match) {
  const candidates = (payload.features || []).filter((feature) =>
    match.test(`${feature.title} ${feature.id}`),
  );
  if (!candidates.length) throw new Error(`objet absent : ${match}`);
  return candidates.sort((a, b) => (b.vertices || 0) - (a.vertices || 0))[0];
}

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Preuve linéaire</title>
<style>
 html,body,#cesium { margin:0; width:100%; height:100%; overflow:hidden; background:#0b1220; }
 #fiche { position:absolute; left:12px; bottom:12px; max-width:min(520px,80vw);
   background:rgba(8,15,28,.86); color:#e8f2ff; font:13px/1.45 system-ui, sans-serif;
   padding:10px 12px; border-radius:10px; border:1px solid rgba(148,197,255,.35); white-space:pre-line; }
</style>
<link rel="stylesheet" href="/cesium/Widgets/widgets.css">
<script src="/cesium/Cesium.js"></script></head>
<body><div id="cesium"></div><div id="fiche">chargement…</div>
<script>
const FAMILY_COLORS = { canal:'#38bdf8', river:'#3b82f6', lake:'#22d3ee', road:'#f59e0b', rail:'#a78bfa', route:'#f472b6' };
function widthForHeight(h){ if(!Number.isFinite(h)) return 2; if(h>8e6) return 1.2; if(h>3e6) return 1.8; if(h>1e6) return 2.4; if(h>4e5) return 3; if(h>15e4) return 3.8; if(h>5e4) return 4.8; return 6; }
const params = new URLSearchParams(location.search);
const layerId = params.get('layer'), slug = params.get('slug');
const viewer = new Cesium.Viewer('cesium', {
  baseLayer: Cesium.ImageryLayer.fromProviderAsync(
    Cesium.TileMapServiceImageryProvider.fromUrl(Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII'))
  ),
  baseLayerPicker:false, geocoder:false, homeButton:false, sceneModePicker:false,
  navigationHelpButton:false, animation:false, timeline:false, fullscreenButton:false,
  infoBox:false, selectionIndicator:false, shadows:false, terrainProvider: new Cesium.EllipsoidTerrainProvider(),
});
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b1220');
viewer.cesiumWidget.creditContainer.style.display = 'none';
// La toile Cesium prend la taille de la fenêtre : une capture étroite ne doit
// pas laisser la scène dans un coin.
const resize = () => { try { viewer.resize(); viewer.scene.requestRender(); } catch {} };
new ResizeObserver(resize).observe(document.getElementById('cesium'));
window.addEventListener('resize', resize);
const coll = viewer.scene.primitives.add(new Cesium.PolylineCollection());
fetch('/data/layers/' + layerId + '.json').then(r => r.json()).then(payload => {
  const feature = payload.features.find(f => f._pick) || null;
  window.__payload = payload;
  draw(payload, params.get('pick'));
}).catch(e => { window.__error = e.message; document.getElementById('fiche').textContent = e.message; });

function draw(payload, pickId) {
  const wanted = payload.features.filter(f => f.id === pickId || (new RegExp(params.get('match'),'i')).test(f.title || ''));
  const feature = wanted.sort((a,b)=>(b.vertices||0)-(a.vertices||0))[0] || payload.features[0];
  const width = widthForHeight(2.2e6);
  for (const f of payload.features) {
    const ring = f.geometry === 'polygon';
    for (const part of f.parts || []) {
      const pts = ring && part.length > 2 && part[0][0] === part[part.length-1][0] && part[0][1] === part[part.length-1][1] ? part.slice(0,-1) : part;
      if (pts.length < 2) continue;
      const flat = []; for (const p of pts) flat.push(p[0], p[1]);
      coll.add({ positions: Cesium.Cartesian3.fromDegreesArray(flat), width, loop: ring,
        material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString(FAMILY_COLORS[f.kind] || FAMILY_COLORS.river) }) });
    }
  }
  const b = feature.bounds;
  const cx = (b[0]+b[2])/2, cy = (b[1]+b[3])/2;
  const spanDeg = Math.max(b[2]-b[0], b[3]-b[1]);
  const height = Math.max(60000, spanDeg * 111320 * 2.4);
  viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(cx, cy, height), orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 } });
  const shape = feature.geometry === 'polygon' ? (feature.parts.length + ' contour(s)') : (feature.parts.length + ' tronçon(s)');
  document.getElementById('fiche').textContent =
    feature.title + '\\nSource : ' + feature.source + '\\n' + feature.lengthKm.toFixed(1) + ' km · ' + shape + ' · ' + feature.vertices + ' sommets' +
    (feature.derived ? '\\nTracé dérivé des deux extrémités.' : '');
  window.__feature = { id: feature.id, title: feature.title, vertices: feature.vertices, parts: feature.parts.length, lengthKm: feature.lengthKm, bounds: b, spanDeg, drawnPolylines: coll.length, singleVertex: (payload.features||[]).filter(f => (f.parts||[]).reduce((s,p)=>s+p.length,0) < 2).length };
  setTimeout(() => { window.__ready = true; }, 1200);
}
</script></body></html>`;

function startServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(PAGE);
      return;
    }
    if (url.pathname.startsWith('/cesium/')) {
      const file = join(CESIUM_ROOT, url.pathname.slice('/cesium/'.length));
      try {
        const body = readFileSync(file);
        const type = file.endsWith('.js')
          ? 'application/javascript'
          : file.endsWith('.css')
            ? 'text/css'
            : file.endsWith('.wasm')
              ? 'application/wasm'
              : 'application/octet-stream';
        response.writeHead(200, { 'Content-Type': type });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end('not found');
      }
      return;
    }
    if (url.pathname.startsWith('/data/layers/')) {
      const file = join(ROOT, 'public', url.pathname);
      try {
        const body = readFileSync(file);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end('not found');
      }
      return;
    }
    response.writeHead(404);
    response.end('not found');
  });
  return new Promise((done) =>
    server.listen(PORT, '0.0.0.0', () => done(server)),
  );
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  // Sans navigateur local (Chromium n'a pas ses bibliothèques ici), le serveur
  // reste ouvert pour le navigateur du panneau : la page est la même.
  if (process.env.SERVE_ONLY === '1') {
    console.log(`preuve linéaire servie sur http://0.0.0.0:${PORT}/`);
    return;
  }
  const browser = await puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--disable-dev-shm-usage',
      '--disable-web-security',
    ],
  });
  const results = [];
  try {
    for (const view of VIEWS) {
      const payload = layer(view.layer);
      const feature = pickFeature(payload, view.match);
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      for (const [width, height, label] of [
        [1440, 900, '1440'],
        [390, 844, '390'],
      ]) {
        await page.setViewport({ width, height, deviceScaleFactor: 1 });
        const url = `http://127.0.0.1:${PORT}/?layer=${view.layer}&slug=${view.slug}&pick=${encodeURIComponent(feature.id)}&match=${encodeURIComponent(view.match.source)}`;
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForFunction('window.__ready === true || window.__error', { timeout: 60_000 }).catch(() => {});
        const error = await page.evaluate('window.__error');
        if (error) throw new Error(`${view.slug} : ${error}`);
        const state = await page.evaluate('window.__feature');
        const path = join(OUT, `lineaire-${view.slug}-${label}.png`);
        await page.screenshot({ path, type: 'png' });
        results.push({ view: view.slug, width, path, state, pageErrors: errors });
      }
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(JSON.stringify(results, null, 1));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

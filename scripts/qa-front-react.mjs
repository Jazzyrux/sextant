#!/usr/bin/env node
/**
 * Géométrie des anciens liens vers ATLAS : `/nautique.html` et
 * `/statut/`, sur 8 vues × 2 thèmes, mesurées sur le build réel.
 *
 * `scripts/qa-front-geometry.mjs` garde sa mesure du globe, inchangée. Ce
 * script-ci ajoute les pages portées : une cible tactile de 44 px, aucun texte
 * coupé, aucun contrôle recouvert, aucun débordement horizontal, et le thème
 * forcé par `data-ui-theme` change bien l'accent.
 *
 *   npm run build && node scripts/build-statut-data.mjs --out dist/statut
 *   npx vite preview --host 127.0.0.1 --port 4173
 *   QA_BASE_URL=http://127.0.0.1:4173 node scripts/qa-front-react.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.QA_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const outDir = path.resolve(root, process.env.QA_SHOTS_DIR || 'qa-shots/front-react');
const PAGES = [
  { name: 'nautique', path: '/nautique.html' },
  { name: 'statut', path: '/statut/' },
];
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

fs.mkdirSync(outDir, { recursive: true });

function probe(page) {
  return page.evaluate(() => {
    const round = (v) => Math.round(v * 100) / 100;
    const painted = (el) => {
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return (
        b.width > 0.5 &&
        b.height > 0.5 &&
        s.display !== 'none' &&
        s.visibility !== 'hidden' &&
        Number(s.opacity) > 0.01
      );
    };
    const name = (el) =>
      (el.id && `#${el.id}`) ||
      (typeof el.className === 'string' && el.className.trim().split(/\s+/)[0]) ||
      el.tagName.toLowerCase();

    const controls = [
      ...document.querySelectorAll('a[href], button, [role="button"], input, select, textarea, summary'),
    ].filter(painted);
    const occluded = [];
    const small = [];
    for (const el of controls) {
      // Exercise every control in the scrollable panel, including those below the fold.
      const pane = el.closest('#panel-coord .body');
      if (pane && pane.scrollHeight > pane.clientHeight) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2;
      const y = b.top + b.height / 2;
      if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) continue;
      if (Math.min(b.width, b.height) < 44)
        small.push({ el: name(el), w: round(b.width), h: round(b.height) });
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
      occluded.push({ el: name(el), by: name(hit) });
    }

    const panelBody = document.querySelector('#panel-coord .body');
    if (panelBody) panelBody.scrollTop = 0;

    const clipped = [];
    for (const el of document.querySelectorAll('body *')) {
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(' ')
        .trim();
      if (!text) continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const s = getComputedStyle(el);
      if (s.overflowX === 'visible') continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      clipped.push({ el: name(el), text: text.slice(0, 40), px: el.scrollWidth - el.clientWidth });
    }

    return {
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      coarse: matchMedia('(pointer: coarse)').matches,
      occluded: { checked: controls.length, count: occluded.length, list: occluded.slice(0, 4) },
      small: { applicable: matchMedia('(pointer: coarse)').matches, count: small.length, list: small.slice(0, 4) },
      clipped: { count: clipped.length, list: clipped.slice(0, 4) },
      overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

// Use actual pointer/touch input so a painted but covered control fails.
// A separate origin store per viewport keeps test data out of existing sessions.
async function exerciseHub(browser, vp) {
  const context = await browser.createBrowserContext();
  const errors = [];
  let step = 'navigation';
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on('pageerror', error => errors.push(String(error?.message || error)));
    await page.setViewport({
      width: vp.width, height: vp.height, isMobile: vp.touch,
      hasTouch: vp.touch, deviceScaleFactor: 1,
    });
    async function activate(selector) {
      await page.waitForSelector(selector, { visible: true });
      await page.$eval(selector, el =>
        el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}));
      await page.waitForFunction(sel => {
        const el = document.querySelector(sel);
        if (!el || el.disabled || el.closest('[inert]')) return false;
        const {left, top, width, height} = el.getBoundingClientRect();
        const target = document.elementFromPoint(left + width / 2, top + height / 2);
        return el.contains(target) && el.getAnimations({subtree:false}).every(a => a.playState !== 'running' || !Number.isFinite(a.effect?.getTiming().iterations));
      }, {}, selector);
      if (vp.touch) await page.tap(selector);
      else await page.click(selector);
    }
    try {
      const response = await page.goto(base+'/?welcome=0', {waitUntil:'domcontentloaded', timeout:60_000});
      if (!response?.ok()) throw Error('HTTP '+response?.status());
      step = 'Raccourci et retour du focus';
      await page.waitForSelector('#atlasHubLaunch', {visible:true});
      await page.focus('#atlasHubLaunch');
      await page.keyboard.down('Alt');
      await page.keyboard.press('KeyJ');
      await page.keyboard.up('Alt');
      await page.waitForFunction(() => document.querySelector('#atlasHub[open]')?.contains(document.activeElement));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#atlasHub[open]') && document.activeElement.id === 'atlasHubLaunch');
      const panelIds = {operations:'coord', territories:'coord', assistant:'ai', sales:'import'};
      for (const tool of ['insights','geofiles','explore','workqueue','operations','scenarios','twin','orchestrator','collab','compute','market','territories','assistant','sales','imagery']) {
        const panel = '#panel-' + (panelIds[tool] || tool);
        step = tool+' / lanceur';
        await activate('#atlasHubLaunch');
        await page.waitForSelector('#atlasHub', {visible:true});
        step = tool+' / ouverture';
        await activate('[data-atlas-tool="'+tool+'"]');
        step = tool+' / contenu';
        await page.waitForFunction(sel => {
          const body = document.querySelector(sel+' .body');
          if (!body || !body.innerText.trim() || !body.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
          const b = body.getBoundingClientRect();
          const x = (Math.max(b.left,0)+Math.min(b.right,innerWidth))/2;
          const y = (Math.max(b.top,0)+Math.min(b.bottom,innerHeight))/2;
          return b.width>0 && b.height>0 && body.contains(document.elementFromPoint(x,y));
        }, {}, panel);
        if (tool==='territories') {
          await page.waitForSelector('#atlasDirectory details.intersection[open] summary', {visible:true});
        }
        if (tool==='scenarios') {
          step='Prévision chronologique';
          await page.$eval(panel+' textarea',field=>{
            field.value=['date,volume,prix',...Array.from({length:36},(_,i)=>
              [new Date(Date.UTC(2020,i,1)).toISOString().slice(0,7),20+i*2,5+i].join(','))].join('\n');
            field.dispatchEvent(new Event('input',{bubbles:true}));
          });
          await activate(panel+' [data-fit]');
          await page.waitForSelector(panel+' [data-export]:not([hidden])');
        }
        if(tool==='twin'){
          step='Capture et rejeu du territoire';
          await page.evaluate(async()=>{
            const api=window.ATLAS_LIVE;
            if(!api.isOn('disease-outbreaks'))await api.toggle('disease-outbreaks',true);
            window.atlasTwin();
          });
          await page.select('#twinLayer','disease-outbreaks');
          await activate(panel+' [data-save]');
          await page.waitForSelector(panel+' [data-play="0"]');
          await activate(panel+' [data-play="0"]');
          await page.waitForFunction(()=>document.querySelector('#panel-twin [data-play="0"]')?.textContent==='Arrêter');
          await activate(panel+' [data-play="0"]');
        }
        if(tool==='imagery'){
          step='Visionneuse de rue · réponse de test';
          // Browser fixture. No real coordinates are sent to a photo service.
          await page.setRequestInterception(true);
          page.on('request', req=>{
            if(req.isInterceptResolutionHandled())return;
            if(req.url()==='https://example.invalid/qa.png')
              return req.respond({status:200,contentType:'image/png',body:fs.readFileSync('public/icons/icon-192.png')});
            if(req.url().startsWith('https://api.panoramax.xyz/api/search?'))
              return req.respond({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
                body:JSON.stringify({features:[{id:'qa',geometry:{coordinates:[2,48]},
                  properties:{datetime:'2026-01-01',license:'QA'},assets:{thumb:{href:'https://example.invalid/qa.png'}}}]})});
            return req.continue();
          });
          await activate(panel+' [data-view=photo]');
          await page.waitForFunction(()=>document.querySelector('#sl-viewer img')?.naturalWidth===192);
          await activate('[data-sl-render="fill"]');
          await page.waitForSelector('[data-sl-render="fill"][aria-checked=true]');
          await activate('#sl-viewer-close');
          await page.waitForSelector('#sl-viewer-wrap',{hidden:true});
        }
        if(tool==='compute'){
          step='Comparaison des comptages sur le relevé embarqué';
          await page.evaluate(async()=>{
            const api=window.ATLAS_LIVE;
            if(!api.isOn('disease-outbreaks'))await api.toggle('disease-outbreaks',true);
            window.atlasCompute();
          });
          await page.select(panel+' select[name=layer]','disease-outbreaks');
          await activate(panel+' .submit');
          await page.waitForFunction(()=>document.querySelector('#panel-compute [data-results]')?.innerText.includes('Comptages identiques'));
        }
        if (tool === 'geofiles') {
          step = 'GeoJSON / lecture';
          const fixture = path.join(outDir, 'melbourne-'+vp.name+'.geojson');
          fs.writeFileSync(fixture, JSON.stringify({
            type: 'FeatureCollection',
            features: [
              {type:'Feature',properties:{},geometry:{type:'Point',coordinates:[144.94,-37.815]}},
              {type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[144.94,-37.815],[144.95,-37.82]]}},
            ],
          }));
          const file = await page.waitForSelector(panel+' input[type=file]');
          await file.uploadFile(fixture);
          await page.waitForFunction(name => {
            const row = document.querySelector('#panel-geofiles article[data-geo]');
            return row?.innerText.includes(name) && /1 point/.test(row.innerText)
              && /1 tracé/.test(row.innerText)
              && document.querySelector('#panel-geofiles [role=status]').textContent.includes('1 / 1')
              && !document.querySelector('#panel-geofiles [role=alert]').textContent;
          }, {}, path.basename(fixture));
          step = 'GeoJSON / masquer';
          await activate(panel+' [data-op=toggle]');
          await page.waitForSelector(panel+' [data-op=toggle][aria-pressed=false]');
          step = 'GeoJSON / recentrer et réafficher';
          await activate(panel+' [data-op=center]');
          await page.waitForSelector(panel+' [data-op=toggle][aria-pressed=true]');
        }
        await page.screenshot({path:path.join(outDir,'hub-'+vp.name+'-'+tool+'.png'), captureBeyondViewport:false});
        if (tool === 'geofiles') {
          step = 'GeoJSON / retirer';
          await activate(panel+' [data-op=remove]');
          await page.waitForFunction(() => !document.querySelector('#panel-geofiles article[data-geo]') &&
            document.querySelector('#panel-geofiles [role=status]')?.textContent.includes('Aucun fichier'));
        }
        step = tool+' / fermeture';
        await activate(panel+' > header .x');
        await page.waitForFunction(sel => !document.querySelector(sel), {}, panel);
        if (errors.length) throw Error(errors.join(' | '));
        console.log('ATLAS hub OK',vp.name,tool);
      }
      // Use an observation from the same packaged survey as the compute test.
      // Offset the camera so zooming must actually move its screen position.
      step = 'Carte / cadrage du relevé';
      const origin = await page.evaluate(async () => {
        const live = window.ATLAS_LIVE;
        const id = 'disease-outbreaks';
        if (!live.isOn(id)) await live.toggle(id, true);
        const row = live.entry(id)?.records.find(p => p && String(p.lat ?? '').trim()
          && String(p.lon ?? '').trim() && Math.abs(p.lat) < 75 && Math.abs(p.lon) <= 180);
        if (!row) throw Error('Relevé sans observation géolocalisée');
        focus({name:'Zone du relevé', lat:Number(row.lat) + 3, lon:Number(row.lon)}, 3);
        return {lat:Number(row.lat), lon:Number(row.lon), layerId:id};
      });
      async function observation(before, direction) {
        // Wait for the rendered camera AND the layer's hit index. A changed
        // zoom value alone would still pass with a stale overlay.
        const handle = await page.waitForFunction((origin, before, direction) => {
          const cam = window.__atlasCam;
          if (!cam || cam.moving || anim || window.ATLAS_LIVE_CAMERA().zoom !== cam.zoom) return false;
          if (before && (cam.zoom - before.zoom) * direction <= 0) return false;
          const [px, py, depth] = project(origin.lat, origin.lon);
          const x = Math.round(px), y = Math.round(py);
          if (depth <= 0 || document.elementFromPoint(x,y)?.id !== 'overlay') return false;
          if (before && Math.hypot(x-before.x,y-before.y) < 2) return false;
          const point = window.ATLAS_LIVE.pick(x,y,6);
          if (!point?.name || point.layerId !== origin.layerId
              || Math.abs(point.lat-origin.lat) > 1e-5 || Math.abs(point.lon-origin.lon) > 1e-5) return false;
          return {x, y, zoom:cam.zoom, name:point.name};
        }, {}, origin, before, direction);
        try { return await handle.jsonValue(); } finally { await handle.dispose(); }
      }
      const initial = await observation(null, 0);
      step = 'Carte / zoom et rafraîchissement';
      await activate('#plus');
      const closer = await observation(initial, 1);
      step = 'Carte / dézoom et rafraîchissement';
      await activate('#minus');
      const point = await observation(closer, -1);
      if (Math.abs(point.zoom-initial.zoom) > 1e-6 || Math.hypot(point.x-initial.x,point.y-initial.y) > 1)
        throw Error('Le zoom inverse a déplacé le relevé');
      step = 'Carte / sélection du point et fiche du relevé';
      if (vp.touch) await page.touchscreen.tap(point.x,point.y);
      else await page.mouse.click(point.x,point.y);
      await page.waitForFunction(({name,lat,lon}) => {
        const card = document.querySelector('.atlas-infocard');
        return card?.getClientRects().length && card.querySelector('#ic-name')?.textContent === name.trim()
          && card.querySelector('.ic-tags')?.textContent.includes('Source publiée')
          && card.querySelector('.ic-position bdi')?.textContent === lat.toFixed(5)+', '+lon.toFixed(5);
      }, {}, {...origin, name:point.name});
      await page.screenshot({path:path.join(outDir,'infocard-'+vp.name+'.png'),captureBeyondViewport:false});
      step = 'Fiche / reconstruction 3D';
      await activate('.atlas-infocard [data-ic-action="replay"]');
      await page.waitForSelector('#atlas-replay[open]',{visible:true});
      const choose=async name=>{
        const id=await page.$eval('#atlas-replay [data-site]',(s,name)=>Array.from(s.options).find(o=>o.text.includes(name)).value,name);
        await page.select('#atlas-replay [data-site]',id);
      };
      await choose('Asiana');
      await activate('#atlas-replay [data-next]');
      await page.waitForSelector('#atlas-replay .ar-empty svg circle:nth-of-type(2)');
      await choose('Tōhoku');
      await page.waitForFunction(()=>document.querySelector('#atlas-replay canvas')?.clientWidth>0 &&
        document.querySelector('#atlas-replay .ar-empty').hidden &&
        document.querySelector('#atlas-replay output').textContent==='1 / 13');
      await activate('#atlas-replay [data-next]');
      await page.waitForFunction(()=>document.querySelector('#atlas-replay output').textContent==='2 / 13');
      const footprint=await page.$eval('#atlas-replay .ar-view',v=>v.querySelector('footer').offsetHeight/v.clientHeight);
      if(footprint>0.3)throw Error('La légende masque la reconstruction 3D');
      await page.screenshot({path:path.join(outDir,'reconstruction-'+vp.name+'.png'),captureBeyondViewport:false});
      await activate('#atlas-replay [data-close]');
      await page.waitForFunction(()=>!document.querySelector('#atlas-replay'));
      console.log('ATLAS reconstruction OK',vp.name);
      step = 'Carte / transmission du point au laboratoire';
      await activate('.atlas-infocard [data-ic-action="analyze"]');
      await page.waitForFunction(({name, lat, lon, layerId}) => {
        const studio = document.querySelector('#panel-studio');
        const scope = studio?.querySelector('select[name=scope]');
        return scope?.disabled && scope.value === 'fixed' && studio.getClientRects().length
          && studio.querySelector('select[name=kind]')?.value === 'obs:'+layerId
          && studio.innerText.includes(name) && studio.innerText.includes(lat.toFixed(5)+'°, '+lon.toFixed(5)+'°');
      }, {}, {...origin, name:point.name});
      if (errors.length) throw Error(errors.join(' | '));
      console.log('ATLAS carte, fiche et laboratoire OK', vp.name);
    } catch (error) {
      await page.screenshot({path:path.join(outDir,'hub-'+vp.name+'-failure.png'), captureBeyondViewport:false}).catch(()=>{});
      throw Error(vp.name+' · '+step+' · '+error.message+' '+errors.join(' | '),{cause:error});
    }
  } finally {
    await context.close();
  }
}

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
const cells = [];
const hubFailures = [];
try {
  for (const pageDef of PAGES) {
    for (const theme of THEMES) {
      for (const vp of VIEWPORTS) {
        const page = await browser.newPage();
        page.setDefaultTimeout(45_000);
        const cell = { page: pageDef.name, theme: theme.name, vp, data: null, error: null };
        try {
          await page.setViewport({
            width: vp.width,
            height: vp.height,
            isMobile: vp.touch,
            hasTouch: vp.touch,
            deviceScaleFactor: 1,
          });
          await page.goto(`${base}${pageDef.path}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
          await page.waitForFunction(
            () => document.querySelectorAll('button, a[href]').length > 3,
            { timeout: 20_000 },
          );
          await page.evaluate(
            (attr) =>
              attr
                ? document.documentElement.setAttribute('data-ui-theme', attr)
                : document.documentElement.removeAttribute('data-ui-theme'),
            theme.attr,
          );
          await new Promise((res) => setTimeout(res, 1200));
          cell.data = await probe(page);
          await page.screenshot({
            path: path.join(outDir, `${pageDef.name}-${vp.name}-${theme.name}.png`),
            captureBeyondViewport: false,
          });
        } catch (error) {
          cell.error = String(error?.message || error);
        }
        await page.close();
        cells.push(cell);
      }
    }
  }
  for (const vp of VIEWPORTS.filter(v => v.width === 390 || v.width === 1440)) {
    try { await exerciseHub(browser, vp); }
    catch (error) { hubFailures.push(error.message); console.error(error); }
  }
  // Run on a clean origin in an isolated page, without a provider or any
  // production account. Use the actual packaged point layer and UI forms.
  for (const width of [390, 1440]) {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({width, height: 900, hasTouch: width < 600});
      await page.goto(base + '/?welcome=0', {waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => window.ATLAS_LIVE?.catalog().some(d => d.id === 'disease-outbreaks'));
      const result = await page.evaluate(async () => {
        const layerId = 'disease-outbreaks';
        const api = window.ATLAS_LIVE;
        await api.load(layerId);
        const first = api.samples(layerId)[0];
        const place = {id:'qa-origin',name:'Zone B',lat:+first.lat,lon:+first.lon,
          source:'QA · position dérivée',layerId,readAt:api.inspect(layerId).at};
        window.atlasAnalyzeAt(place);
        const form = document.querySelector('#panel-studio form');
        if (form.elements.kind.value !== 'obs:'+layerId) throw Error('Layer changed');
        form.elements.radius.value = '5';
        form.elements.other.value = '20';
        form.requestSubmit();
        document.querySelector('#missionResult').click();
        const mission = document.querySelector('#panel-coord form[data-form=mission]');
        for (const [k,v] of Object.entries({title:'QA',owner:'local',start:'2097-01-02T10:00',
          end:'2097-01-02T12:00',due:'2097-01-03',budget:'500',pax:'12'})) mission.elements[k].value=v;
        mission.requestSubmit();
        const m = JSON.parse(localStorage.getItem('atlas.coordination.1')).missions[0];
        return m.loc.id===place.id && m.loc.lat===place.lat && m.loc.lon===place.lon &&
          m.analysis.origin.id===place.id && m.analysis.c.kind==='obs:'+layerId &&
          m.analysis.c.radius===5 && m.analysis.c.other===20 && m.analysis.a>0 && !('rows' in m.analysis);
      });
      if (!result) throw Error('Mission and layer context diverged');
      console.log('ATLAS layer → studio → mission OK',width);
      await page.evaluate(async () => {
        // Deterministic geometry, independent of live suppliers.
        const live=window.ATLAS_LIVE;
        const square=(label,x)=>({label,parts:[[[x,0],[x+1,0],[x+1,1],[x,1],[x,0]]]});
        const entries={
          positions:{kind:'points',status:'chargée',records:[{lat:0.5,lon:0.5},{lat:0.5,lon:1.5},{lat:0.6,lon:1.6}]},
          districts:{kind:'polygons',status:'chargée',records:[square('Ouest',0),square('Est',1)]},
        };
        const root=document.createElement('div');
        document.body.append(root);
        try {
          window.ATLAS_LIVE={...live,catalog:()=>Object.keys(entries).map(id=>({id,label:id})),
            isOn:id=>!!entries[id],entry:id=>entries[id],inspect:id=>({type:entries[id].kind})};
          window.atlasDirectory(root);
          const box=root.querySelector('.intersection');
          const [a,b]=box.querySelectorAll('input');
          a.value='Ouest #1';
          b.value='Est #2';
          await box.querySelector('button').onclick();
          const values=[...box.querySelectorAll('.amount')].map(el=>el.textContent);
          if(values.join(',')!=='1,2')throw Error('Wrong territorial split: '+box.textContent);
        } finally {root.remove();window.ATLAS_LIVE=live}
      });
      console.log('ATLAS two-zone comparison OK',width);

    } finally {await context.close()}
  }
} finally {
  await browser.close();
}

const accentAt = (pageName, themeName) =>
  cells.find(
    (c) => c.page === pageName && c.theme === themeName && c.vp.name === 'desktop-1440',
  )?.data?.accent;
const themeApplied = Object.fromEntries(
  PAGES.map((p) => [
    p.name,
    Boolean(
      accentAt(p.name, 'apple') &&
        accentAt(p.name, 'cyber') &&
        accentAt(p.name, 'apple') !== accentAt(p.name, 'cyber'),
    ),
  ]),
);

const rows = cells.map((c) => {
  const d = c.data;
  return {
    page: c.page,
    vp: `${c.vp.width}×${c.vp.height}`,
    theme: c.theme,
    error: c.error,
    accent: d?.accent || '—',
    occluded: d ? `${d.occluded.count}/${d.occluded.checked}` : '—',
    occludedList: d?.occluded.list || [],
    small: d ? (d.small.applicable ? String(d.small.count) : `pointeur fin (${d.small.count})`) : '—',
    smallList: d?.small.list || [],
    clipped: d?.clipped.count ?? '—',
    clippedList: d?.clipped.list || [],
    overflowX: d?.overflowX ?? '—',
  };
});

const num = (v) => Number(String(v).split('/')[0].replace(/\D/g, '') || 0);
const bad = rows.filter(
  (r) =>
    r.error ||
    num(r.occluded) ||
    (r.small !== '—' && !String(r.small).startsWith('pointeur') && num(r.small)) ||
    num(r.clipped) ||
    num(r.overflowX) ||
    !themeApplied[r.page],
);

const md = [];
md.push('# Géométrie ATLAS — nautique et statut');
md.push('');
md.push(`- URL : ${base}`);
md.push(`- Passage : ${new Date().toISOString()}`);
md.push(
  `- ${PAGES.length} pages × ${VIEWPORTS.length} vues × ${THEMES.length} thèmes = ${rows.length} cellules ; ${bad.length} en échec`,
);
for (const p of PAGES) md.push(`- Thème forcé sur ${p.name} : ${themeApplied[p.name]}`);
md.push('');
md.push('| Page | Vue | Thème | Erreur | Recouverts | <44 px | Coupé | Débord. X | Accent |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows)
  md.push(
    `| ${r.page} | ${r.vp} | ${r.theme} | ${r.error ? 'oui' : 'non'} | ${r.occluded} | ${r.small} | ${r.clipped} | ${r.overflowX} | ${r.accent} |`,
  );
for (const r of rows) {
  if (r.occludedList.length)
    md.push(
      `- ${r.page} · ${r.vp} / ${r.theme} · recouverts : ${r.occludedList.map((o) => `${o.el} par ${o.by}`).join(' ; ')}`,
    );
  if (r.smallList.length)
    md.push(
      `- ${r.page} · ${r.vp} / ${r.theme} · < 44 px : ${r.smallList.map((t) => `${t.el} ${t.w}×${t.h}`).join(' ; ')}`,
    );
  if (r.clippedList.length)
    md.push(
      `- ${r.page} · ${r.vp} / ${r.theme} · coupés : ${r.clippedList.map((t) => `${t.el} « ${t.text} » +${t.px}px`).join(' ; ')}`,
    );
  if (r.error) md.push(`- ${r.page} · ${r.vp} / ${r.theme} · non mesurable : ${r.error}`);
}
md.push('', '## Parcours ATLAS');
md.push(...(hubFailures.length ? hubFailures : ['Les douze espaces ont été ouverts et fermés sur mobile et ordinateur.']));
const markdown = md.join('\n');
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ themeApplied, cells: rows, hubFailures }, null, 2));
fs.writeFileSync(path.join(outDir, 'report.md'), markdown);
console.log(markdown);
if (!rows.some((r) => !r.error)) {
  console.error('Aucune cellule mesurée : les pages ne se chargent pas.');
  process.exit(1);
}
if (hubFailures.length) process.exitCode = 1;
if (bad.length) {
  console.error('Échec de la géométrie ATLAS.');
  process.exit(1);
}

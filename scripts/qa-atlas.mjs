#!/usr/bin/env node
/**
 * Preuve navigateur de l'atlas CKAN complet.
 *
 *   node scripts/qa-atlas.mjs
 *   QA_BASE_URL=http://127.0.0.1:4173 node scripts/qa-atlas.mjs
 *
 * Pour chaque couche de `src/layers/atlas/registry.js` : activation par le
 * dataManager de la page servie, attente du chargement, contrôle que la
 * collection Cesium contient autant de primitives que de points chargés,
 * positionnement de la caméra sur un point, `drillPick` au centre de l'écran
 * pour prouver que le point est réellement rendu, puis désactivation.
 *
 * Le nombre attendu vient de `/api/pipeline/atlas/<id>/points?limit=5000`
 * (le même endpoint que la couche interroge), et le total mesuré du catalogue
 * `/api/pipeline/atlas`. Les erreurs JS, les erreurs console de la page et les
 * échecs réseau atlas sont attribués à la couche active.
 *
 * Rapport JSON : `.gev-logs/atlas-qa-report.json`. Sortie 1 si une couche ne
 * s'affiche pas, si un comptage diverge ou si une erreur est levée.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer';

import { ATLAS_LAYERS } from '../src/layers/atlas/registry.js';
import { chromeExecutablePath } from './qa-chrome.mjs';

const BASE = (process.env.QA_BASE_URL || 'http://127.0.0.1:4173').replace(
  /\/+$/,
  '',
);
const PIPELINE = (
  process.env.QA_PIPELINE_URL || 'http://127.0.0.1:4190'
).replace(/\/+$/, '');
const REPORT = process.env.QA_REPORT || '.gev-logs/atlas-qa-report.json';
const ONLY = (process.env.QA_ONLY || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const VIEW_HEIGHT = Number(process.env.QA_VIEW_HEIGHT) || 15_000;

function credentials(file = '.gev/owner-access.txt') {
  const text = readFileSync(file, 'utf8');
  const user = /^user=(.+)$/m.exec(text)?.[1]?.trim();
  const password = /^password=(.+)$/m.exec(text)?.[1]?.trim();
  if (!user || !password) throw new Error(`identifiants illisibles : ${file}`);
  return { user, password };
}

/** Le port 4190 est un port bloqué par fetch/undici : on lit via http. */
function readJson(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(
      url,
      { headers: { Accept: 'application/json' } },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          let payload = {};
          try {
            payload = body ? JSON.parse(body) : {};
          } catch {
            reject(new Error(`${url} → JSON invalide`));
            return;
          }
          if (response.statusCode >= 400) {
            reject(
              new Error(
                `${url} → HTTP ${response.statusCode} ${payload?.error || ''}`.trim(),
              ),
            );
            return;
          }
          resolve(payload);
        });
      },
    );
    request.on('error', reject);
    request.setTimeout(60_000, () =>
      request.destroy(new Error(`${url} → timeout`)),
    );
  });
}

// --- Ce que le serveur publie, avant d'ouvrir le navigateur -----------------

const catalog = await readJson(`${PIPELINE}/api/pipeline/atlas`);
assert.ok(Array.isArray(catalog.layers), 'catalogue atlas illisible');
const catalogById = new Map(catalog.layers.map((layer) => [layer.id, layer]));
const registryIds = ATLAS_LAYERS.map((layer) => layer.id);
const catalogIds = catalog.layers.map((layer) => layer.id);
assert.equal(
  catalog.layers.length,
  ATLAS_LAYERS.length,
  'le catalogue et le registre client ne publient pas le même nombre de couches',
);
assert.deepEqual(
  [...catalogIds].sort(),
  [...registryIds].sort(),
  'le catalogue et le registre client divergent',
);
for (const layer of ATLAS_LAYERS) {
  assert.ok(layer.label && layer.color && layer.icon, `${layer.id} incomplet`);
  assert.ok(
    catalogById.has(layer.id),
    `${layer.id} absent de /api/pipeline/atlas`,
  );
}

const expected = new Map();
const expectedFailures = [];
await Promise.all(
  ATLAS_LAYERS.map(async (layer) => {
    try {
      const payload = await readJson(
        `${PIPELINE}${catalogById.get(layer.id).endpoint}?limit=50000`,
      );
      if (!(payload.plotted > 0))
        throw new Error(`plotted=${payload.plotted}`);
      if (payload.total !== catalogById.get(layer.id).points)
        throw new Error(
          `total ${payload.total} ≠ catalogue ${catalogById.get(layer.id).points}`,
        );
      expected.set(layer.id, {
        total: payload.total,
        plotted: payload.plotted,
      });
    } catch (error) {
      expectedFailures.push(`${layer.id}: ${error.message}`);
    }
  }),
);
assert.deepEqual(expectedFailures, [], expectedFailures.join(' ; '));

// --- La page servie ---------------------------------------------------------

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 240_000,
  executablePath:
    process.env.PUPPETEER_EXECUTABLE_PATH ||
    chromeExecutablePath() ||
    (await puppeteer.executablePath()),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
});

const rows = [];
let current = null;
const pageErrors = [];
const consoleErrors = [];
const networkFailures = [];
const atlasResponses = new Map();

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900 });
  // La garde d'accès exige TLS ; le navigateur local annonce le schéma du proxy.
  // L'en-tête fuit vers les tiers, d'où des erreurs CORS de police : elles sont
  // écartées plus bas via l'URL de la console, pas en assouplissant le contrôle.
  await page.setExtraHTTPHeaders({ 'X-Forwarded-Proto': 'https' });

  page.on('pageerror', (error) => {
    pageErrors.push({
      layer: current,
      error: (error.stack || error.message).slice(0, 500),
    });
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // L'en-tête TLS synthétique fait refuser les tuiles OSM, les polices et
    // ArcGIS en CORS, et la garde répond 401 au manifeste : ce sont des
    // artefacts du harness, pas des erreurs de l'application. Les échecs de
    // l'atlas sont suivis séparément par réponse/requête, pas ici.
    if (/^Access to .* at 'https?:\/\/(?!127\.0\.0\.1)/i.test(text)) return;
    if (/^Failed to load resource:/i.test(text)) return;
    if (/^Manifest fetch from .* failed/i.test(text)) return;
    const url = message.location()?.url || '';
    if (/manifest\.webmanifest|favicon\.ico/.test(url)) return;
    consoleErrors.push({ layer: current, text: text.slice(0, 300), url });
  });
  page.on('response', (response) => {
    const url = response.url();
    if (!url.includes('/api/pipeline/atlas')) return;
    const id = /atlas\/([a-z0-9-]+)\/(?:points|status)/.exec(url)?.[1] || 'catalog';
    atlasResponses.set(id, (atlasResponses.get(id) || 0) + 1);
    if (response.status() >= 400)
      networkFailures.push({
        layer: id,
        status: response.status(),
        url: url.slice(0, 200),
      });
  });
  page.on('requestfailed', (request) => {
    if (!request.url().includes('/api/pipeline/atlas')) return;
    const id =
      /atlas\/([a-z0-9-]+)\/(?:points|status)/.exec(request.url())?.[1] ||
      'catalog';
    networkFailures.push({
      layer: id,
      error: request.failure()?.errorText || 'request failed',
      url: request.url().slice(0, 200),
    });
  });

  const { user, password } = credentials();
  await page.goto(`${BASE}/login`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await page.type('#user', user);
  await page.type('#password', password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60_000 }),
    page.click('button[type="submit"]'),
  ]);
  assert.ok(page.url().startsWith(`${BASE}/`), `connexion échouée : ${page.url()}`);

  await page.waitForFunction(
    () => (window.__godsEyeView?.dataManager?.layers?.size || 0) > 0,
    { timeout: 180_000, polling: 500 },
  );
  // Best-effort : la carte de premier lancement peut être masquée ou animée.
  // drillPick lit le canvas, pas le DOM ; un échec de clic ne doit pas arrêter.
  const explore = await page.$('[data-first-run-choice="explore"]');
  if (explore) {
    await explore.click().catch(() => page.keyboard.press('Escape'));
    await page
      .waitForFunction(
        () => !document.querySelector('#first-run-launcher.visible'),
        { timeout: 5_000 },
      )
      .catch(() => {});
  }

  // L'introduction de la page peut encore piloter la caméra pendant quelques
  // secondes : on l'arrête avant de mesurer le premier point, sinon setView est
  // écrasé et drillPick interroge le vide (observé sur les deux premières
  // couches polygonales).
  await page.evaluate(() => {
    window.__godsEyeView.viewer.camera.cancelFlight?.();
  });
  await new Promise((resolve) => setTimeout(resolve, 1_500));

  const registered = await page.evaluate(() => [
    ...window.__godsEyeView.dataManager.layers.keys(),
  ]);
  const missing = registryIds.filter((id) => !registered.includes(id));
  assert.deepEqual(missing, [], `couches absentes du client : ${missing.join(', ')}`);

  const panelIds = await page.$$eval('[data-layer-id]', (nodes) =>
    nodes.map((node) => node.getAttribute('data-layer-id')),
  );
  const panelMissing = registryIds.filter((id) => !panelIds.includes(id));
  assert.deepEqual(
    panelMissing,
    [],
    `couches absentes du panneau : ${panelMissing.join(', ')}`,
  );
  console.log(
    `[INFO] ${registryIds.length} couches au registre, ${registered.length} au client, ${panelIds.length} lignes au panneau`,
  );

  const selected = ONLY.length
    ? ATLAS_LAYERS.filter((layer) => ONLY.includes(layer.id))
    : ATLAS_LAYERS;
  for (const layer of selected) {
    current = layer.id;
    const want = expected.get(layer.id);
    const row = {
      id: layer.id,
      label: layer.label,
      country: layer.country,
      area: layer.area,
      theme: layer.theme,
      color: layer.color,
      apiTotal: want.total,
      apiPlotted: want.plotted,
      loaded: null,
      visiblePoints: null,
      activeLevel: null,
      levelCounts: null,
      drawn: null,
      estimated: null,
      picked: false,
      pickHits: null,
      status: 'FAIL',
      error: null,
    };
    try {
      const enabled = await page.evaluate(
        (id) => window.__godsEyeView.dataManager.setEnabled(id, true),
        layer.id,
      );
      assert.equal(enabled, true, 'setEnabled a refusé la couche');

      await page.waitForFunction(
        (id) => {
          const stats = window.__godsEyeView?.dataManager?.layers
            ?.get(id)
            ?.module.getRenderStats?.();
          return Boolean(stats && stats.visible && stats.points > 0 && stats.drawn > 0);
        },
        { timeout: 90_000, polling: 250 },
        layer.id,
      );

      const stats = await page.evaluate(
        (id) =>
          window.__godsEyeView.dataManager.layers
            .get(id)
            .module.getRenderStats(),
        layer.id,
      );
      row.loaded = stats.points;
      row.visiblePoints = stats.visiblePoints;
      row.activeLevel = stats.activeLevel;
      row.drawn = stats.drawn;
      row.estimated = stats.estimated;
      assert.equal(stats.label, layer.label, 'étiquette du module divergente');
      assert.equal(stats.color, layer.color, 'couleur du module divergente');
      assert.equal(
        want.plotted,
        want.total,
        `${want.plotted} points servis ≠ ${want.total} publiés : la couche est tronquée`,
      );
      assert.equal(
        stats.points,
        want.plotted,
        `${stats.points} points chargés ≠ ${want.plotted} publiés par l'API`,
      );
      assert.equal(
        stats.drawn,
        stats.visiblePoints,
        `${stats.drawn} primitives dessinées ≠ ${stats.visiblePoints} points visibles au niveau ${stats.activeLevel}`,
      );

      // Un indicateur à plusieurs niveaux doit réellement changer de maille
      // avec l'altitude : maille large au monde, mailles fines en zoomant.
      const levelProbe = await page.evaluate(
        async (id) => {
          const app = window.__godsEyeView;
          const Cesium = window.__CESIUM__;
          const module = app.dataManager.layers.get(id)?.module;
          const points = module.getPoints?.() || [];
          const point = points.find(
            (candidate) =>
              Number.isFinite(candidate.lat) && Number.isFinite(candidate.lon),
          );
          if (!point) return null;
          const byLevel = {};
          for (const entry of points)
            byLevel[entry.level || 3] = (byLevel[entry.level || 3] || 0) + 1;
          const viewer = app.viewer;
          const pose = (height) => {
            viewer.camera.cancelFlight?.();
            viewer.camera.setView({
              destination: Cesium.Cartesian3.fromDegrees(
                point.lon,
                point.lat,
                height,
              ),
              orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
            });
            viewer.render();
          };
          const wait = () =>
            new Promise((resolve) => setTimeout(resolve, 600));
          pose(12_000_000);
          await wait();
          const world = module.getRenderStats();
          pose(15_000);
          await wait();
          const local = module.getRenderStats();
          return {
            byLevel,
            world: {
              level: world.activeLevel,
              visible: world.visiblePoints,
            },
            local: {
              level: local.activeLevel,
              visible: local.visiblePoints,
            },
          };
        },
        layer.id,
      );
      row.levelCounts = levelProbe?.byLevel || null;
      row.levelProbe = levelProbe;
      if (Array.isArray(layer.levelList) && layer.levelList.length > 1) {
        assert.ok(levelProbe, `${layer.id} : aucun point pour tester les niveaux`);
        assert.ok(
          Object.keys(levelProbe.byLevel).length > 1,
          `${layer.id} : un seul niveau chargé`,
        );
        assert.equal(
          levelProbe.world.level,
          1,
          `${layer.id} : le dézoom ne sélectionne pas la maille large`,
        );
        assert.equal(
          levelProbe.local.level,
          Math.max(...layer.levelList.map((entry) => entry.value)),
          `${layer.id} : le zoom ne sélectionne pas la maille fine`,
        );
        assert.ok(
          levelProbe.local.visible > levelProbe.world.visible,
          `${layer.id} : ${levelProbe.world.visible} points au monde, ${levelProbe.local.visible} en zoom`,
        );
      }

      const pick = await page.evaluate(
        async (id) => {
          const app = window.__godsEyeView;
          const Cesium = window.__CESIUM__;
          const module = app.dataManager.layers.get(id)?.module;
          const points = module.getPoints?.() || [];
          const point = points.find(
            (candidate) =>
              Number.isFinite(candidate.lat) && Number.isFinite(candidate.lon),
          );
          if (!point) return { picked: false, reason: 'aucun point fini' };
          const viewer = app.viewer;
          const destination = Cesium.Cartesian3.fromDegrees(
            point.lon,
            point.lat,
            15_000,
          );
          const pose = () => {
            viewer.camera.cancelFlight?.();
            viewer.camera.setView({
              destination,
              orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
            });
          };
          pose();
          viewer.render();
          await new Promise((resolve) => setTimeout(resolve, 500));
          // Une animation de scène peut reprendre la caméra : on repose la vue
          // jusqu'à ce que l'altitude soit réellement celle demandée.
          for (let attempt = 0; attempt < 4; attempt += 1) {
            pose();
            viewer.render();
            if (
              Math.abs(viewer.camera.positionCartographic.height - 15_000) <
              1_500
            )
              break;
            await new Promise((resolve) => setTimeout(resolve, 350));
          }
          viewer.render();
          const canvas = viewer.canvas;
          const cx = canvas.clientWidth / 2;
          const cy = canvas.clientHeight / 2;
          // Un seul pick au centre : drillPick traverse les tuiles 3D des
          // centres urbains denses (Toronto, Hong Kong) et peut bloquer le
          // protocole bien au-delà de 240 s. Le point de la couche est sous
          // la caméra, donc le pick superficiel suffit à prouver sa présence.
          const picked = viewer.scene.pick(new Cesium.Cartesian2(cx, cy));
          const hits = picked ? 1 : 0;
          const owned =
            picked?.id?.layerId === id ||
            picked?.primitive?.id?.layerId === id ||
            picked?.id?.point?.layerId === id;
          if (owned) return { picked: true, hits };
          return {
            picked: false,
            hits,
            reason: 'aucune primitive de la couche au centre',
          };
        },
        layer.id,
      );
      row.picked = pick.picked;
      row.pickHits = pick.hits;
      assert.equal(pick.picked, true, pick.reason || 'point non rendu');

      // Le retour de setEnabled dépend du module (état ou succès) ; la preuve
      // de désactivation est la collection vidée, pas cette valeur.
      await page.evaluate(
        (id) => window.__godsEyeView.dataManager.setEnabled(id, false),
        layer.id,
      );
      await page.waitForFunction(
        (id) => {
          const stats = window.__godsEyeView?.dataManager?.layers
            ?.get(id)
            ?.module.getRenderStats?.();
          return !stats || (stats.drawn === 0 && !stats.visible);
        },
        { timeout: 30_000, polling: 250 },
        layer.id,
      );

      row.status = 'PASS';
    } catch (error) {
      row.error = String(error?.message || error).slice(0, 300);
      // Leave nothing enabled for the next layer.
      await page
        .evaluate(
          (id) => window.__godsEyeView.dataManager.setEnabled(id, false),
          layer.id,
        )
        .catch(() => {});
    }
    const mark = row.status === 'PASS' ? 'PASS' : 'FAIL';
    console.log(
      `[${mark}] ${row.id} — ${row.drawn ?? '—'}/${row.loaded ?? '—'} primitives ` +
        `(API ${row.apiPlotted}/${row.apiTotal}, estimés ${row.estimated ?? '—'}, ` +
        `pick ${row.picked ? 'oui' : 'non'}${row.error ? ` · ${row.error}` : ''})`,
    );
    rows.push(row);
    current = null;
  }

  mkdirSync(path.dirname(REPORT), { recursive: true });
  const failed = rows.filter((row) => row.status !== 'PASS');
  const unsolicited = networkFailures.filter(
    (failure) => !rows.some((row) => row.id === failure.layer),
  );
  const report = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    pipeline: PIPELINE,
    layers: rows,
    totals: {
      layers: rows.length,
      passed: rows.length - failed.length,
      failed: failed.length,
      points: rows.reduce((sum, row) => sum + (row.loaded || 0), 0),
      estimated: rows.reduce((sum, row) => sum + (row.estimated || 0), 0),
    },
    pageErrors,
    consoleErrors,
    networkFailures,
    unsolicitedNetworkFailures: unsolicited,
  };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`[INFO] rapport écrit : ${REPORT}`);

  const pageError = pageErrors[0];
  const consoleError = consoleErrors[0];
  const networkError = networkFailures[0];
  console.log(
    `\n${report.totals.passed}/${report.totals.layers} couches rendues · ` +
      `${report.totals.points} primitives · ${report.totals.estimated} positions estimées\n` +
      `Erreurs JS : ${pageErrors.length} · console page : ${consoleErrors.length} · ` +
      `réseau atlas : ${networkFailures.length}`,
  );
  if (pageError) console.error(`[JS] ${pageError.layer}: ${pageError.error}`);
  if (consoleError)
    console.error(`[CONSOLE] ${consoleError.layer}: ${consoleError.text}`);
  if (networkError)
    console.error(
      `[RÉSEAU] ${networkError.layer}: ${networkError.status || networkError.error} ${networkError.url}`,
    );

  if (failed.length || pageErrors.length || consoleErrors.length || networkFailures.length) {
    console.error('\nÉCHEC : le catalogue publié ne s’affiche pas intégralement.');
    process.exitCode = 1;
  } else {
    console.log('\nQA atlas complet : OK — toutes les couches publiées s’affichent.');
  }
} finally {
  await browser.close();
}

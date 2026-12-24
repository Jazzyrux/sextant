import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { queryZoneTravel } from '../src/layers/franceIgn/zoneBusiness.js';
import { rechercherActualites, chargerSeriesInsee } from '../scripts/atlas-equipe-agents.mjs';

const RSS_SEDAN = `<?xml version="1.0"?><rss><channel>
<item><title>Sedan : un chantier lancé rue de la Victoire</title><link>https://exemple.test/actus/sedan-chantier</link><pubDate>Tue, 23 Dec 2026 09:00:00 GMT</pubDate><source>ICI Champagne-Ardenne</source></item>
</channel></rss>`;

test('étape 72 — budget Worker : sans repli par paires, la matrice OSRM rend WORKER_BUDGET_MATRIX et le volume', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return new Response('indisponible', { status: 503 });
  };
  const res = await queryZoneTravel({
    points: '2.35,48.85;2.36,48.86;2.37,48.87', profile: 'car', fetchImpl,
    clock: () => 1700000000000, forceRefresh: true, sleep: async () => {},
    osrmMinIntervalMs: 0, skipDiscovery: true, maxPairCalls: 0,
  });
  assert.equal(res.ok, false);
  assert.equal(res.mode, 'matrix');
  assert.equal(res.errorCode, 'WORKER_BUDGET_MATRIX');
  assert.equal(res.pairsNeeded, 6);
  assert.equal(res.maxRouteCalls, 0);
  assert.match(res.error, /6 appels nécessaires, plafond 0/);
  assert.ok(!urls.some((u) => u.includes('/route/v1/')), 'aucun repli par paires');
  assert.ok(urls.every((u) => u.includes('/table/v1/')), 'seuls les appels table sont tentés');
  assert.ok(!urls.some((u) => u.includes('data.gouv.fr')), 'découverte sautéée');
});

test('étape 72 — actualité : Google puis Bing en échec sont écrits avec leur code, le flux ICI direct rend un fait daté', async () => {
  const urls = [];
  const reader = {
    canUse: () => true,
    async urlFetch(url) {
      urls.push(String(url));
      if (String(url).includes('news.google.com')) throw new Error('GET news.google.com : HTTP 429');
      if (String(url).includes('bing.com')) throw new Error('GET bing.com : HTTP 503');
      if (String(url).includes('ici.fr')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      throw new Error(`source inattendue : ${url}`);
    },
  };
  const res = await rechercherActualites(reader, 'Sedan Ardennes actualité locale', null, { light: true, dept: '08', commune: 'Sedan' });
  assert.equal(res.ok, true);
  assert.match(res.source, /ICI champagne-ardenne/);
  assert.equal(res.articles.length, 1);
  assert.equal(res.articles[0].url, 'https://exemple.test/actus/sedan-chantier');
  assert.match(res.articles[0].publishedAt, /^2026-12-23T09:00:00/);
  assert.equal(res.tried[0].source, 'Google News RSS');
  assert.equal(res.tried[0].ok, false);
  assert.equal(res.tried[0].code, 'HTTP_429');
  assert.equal(res.tried[1].source, 'Bing News RSS');
  assert.equal(res.tried[1].code, 'HTTP_503');
  assert.equal(res.tried[2].ok, true);
  assert.ok(urls.every((u) => !u.includes('gdeltproject')), 'GDELT non tenté après succès ICI');
  assert.equal(urls.length, 3);
});

test('étape 72 — série INSEE réelle : population 2017-2024 et niveau de vie 2017-2021 lus depuis l’agrégat statique', async () => {
  const reader = {
    async assetJson(path) {
      const p = new URL(`../public${path}`, import.meta.url);
      return JSON.parse(await readFile(p, 'utf8'));
    },
  };
  const out = await chargerSeriesInsee(reader, '28', ['28085', '99999']);
  assert.ok(out.meta.millesimes.population.includes(2017) && out.meta.millesimes.population.includes(2024));
  assert.ok(out.meta.millesimes.revenu.includes(2017) && out.meta.millesimes.revenu.includes(2021));
  const pop = out.byCode['28085'].pop;
  const rev = out.byCode['28085'].rev;
  assert.equal(Object.keys(pop).length, 8);
  assert.equal(Object.keys(rev).length, 5);
  assert.equal(pop['2017'], 38578);
  assert.equal(pop['2024'], 38753);
  assert.equal(rev['2017'], 21000);
  assert.equal(rev['2021'], 22770);
  assert.equal(out.byCode['99999'], undefined);
});

test('étape 72 — mobile : le film cadre plus près dès le premier plan sans toucher au desktop', async () => {
  const js = await readFile(new URL('../public/atlas/dossier-atelier.js', import.meta.url), 'utf8');
  assert.match(js, /const mobileZoom = !desktop\(\) \? Math\.min\(14\.5, baseZoom \+ 0\.85\) : baseZoom;/);
  assert.match(js, /ex\.focusZone\?\.\(\{ lat: step\.focus\.lat, lon: step\.focus\.lon, zoom: mobileZoom/);
  assert.match(js, /data-adp-play-film/);
  assert.match(js, /data-ind-id/);
  assert.match(js, /atlas-film-reading/);
});

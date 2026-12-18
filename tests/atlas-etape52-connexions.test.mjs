import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script, createContext } from 'node:vm';

import {
  AI_KEYLESS_PROVIDERS,
  AI_TOKENHARBOR_LIMITS,
  posterChatCompletion,
} from '../src/services/aiProviders.js';
import { appelerInsightSansCle } from '../server/providers/ai.js';
import {
  AISSTREAM_LIMITE_FOURNISSEUR,
  bornerBoitesAis,
  decouperBoiteAis,
  fetchDigitrafficAis,
} from '../server/providers/vessels/ais-live.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Exécute un script navigateur IIFE avec un window/fetch factices. */
function executerScript(path, { fetchImpl, helpers = {} } = {}) {
  const registres = [];
  const context = createContext({
    console,
    URL,
    TextDecoder,
    TextEncoder,
    AbortSignal,
    fetch: fetchImpl || ((...args) => fetch(...args)),
    window: {
      location: { protocol: 'file:' },
      ATLAS_OPEN_BASES_V2: {
        helpers,
        register(def) {
          registres.push(def);
        },
      },
      ATLAS_GTFS_STOPS: { registerRegion(def) { registres.push(def); } },
    },
  });
  new Script(read(path)).runInContext(context);
  return { context, registres, window: context.window };
}

test('étape 52 — IRVE : la consolidation CSV courante est découverte, pas la documentation', async () => {
  const appels = [];
  const apiUrl = 'https://www.data.gouv.fr/api/1/datasets/base-nationale-des-irve-data-gouv-infrastructures-de-recharge-pour-vehicules-electriques-donnees-statiques/';
  const csvUrl = 'https://static.data.gouv.fr/resources/irve/20261218/consolidation-etalab-schema-irve-statique-v-2.3.1-20261218.csv';
  const streamed = [];
  const fetchImpl = async (url) => {
    appels.push(String(url));
    assert.equal(String(url), apiUrl);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        resources: [
          {
            title: 'Documentation sur la consolidation - 20261218',
            format: 'csv',
            url: 'https://static.data.gouv.fr/resources/irve/20261218/ref-table-etalab-schema-irve-statique.csv',
            last_modified: '2026-12-18T04:34:08Z',
          },
          {
            title: 'Consolidation de la dernière version à date du schéma (v2.3.1) - 20261218',
            format: 'csv',
            url: csvUrl,
            last_modified: '2026-12-18T04:32:37Z',
          },
          {
            title: 'Export au format geojson (v2.3.1)',
            format: 'geojson',
            url: 'https://static.data.gouv.fr/resources/irve/20261218/consolidation.geojson',
            last_modified: '2026-12-18T04:32:43Z',
          },
        ],
      }),
    };
  };
  const { registres } = executerScript('public/atlas/open-bases-v2-irve.js', {
    fetchImpl,
    helpers: {
      streamCsv: async (url, _sep, onRow) => {
        streamed.push(url);
        onRow(['id_pdc_itinerance', 'nom_station', 'adresse_station', 'coordonneesXY', 'nbre_pdc', 'puissance_nominale', 'nom_operateur', 'consolidated_commune']);
        onRow(['FR123', 'Borne test', '1 rue A', '[2.35, 48.85]', '2', '22', 'Opérateur', '75056']);
      },
    },
  });
  const irve = registres.find((entry) => entry.id === 'ouv-fr-irve');
  assert.ok(irve, 'lecteur IRVE enregistré');
  const result = await irve.read();
  assert.deepEqual(appels, [apiUrl], 'URL de l’API data.gouv appelée une fois');
  assert.deepEqual(streamed, [csvUrl], 'seule la consolidation CSV est lue, jamais la documentation');
  assert.equal(result.count, 1);
  assert.equal(result.records[0].lat, 48.85);
  assert.equal(result.records[0].lon, 2.35);
  assert.match(result.derived.note, /1 lignes IRVE lues · 1 points de charge géolocalisés/);
});

test('étape 52 — GTFS : la résolution data.gouv choisit le ZIP GTFS courant, jamais le NeTEx', async () => {
  const api = 'https://www.data.gouv.fr/api/1/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands/';
  const gtfsUrl = 'https://static.data.gouv.fr/resources/gtfs/20261217/gtfs.zip';
  const netexUrl = 'https://static.data.gouv.fr/resources/netex/20261217/netex.zip';
  let appels = 0;
  const { window } = executerScript('public/atlas/open-bases-v8-gtfs-arrets.js', {
    helpers: { parseCsvLine: () => ({ row: [], incomplete: false }) },
    fetchImpl: async (url) => {
      appels += 1;
      assert.equal(String(url), api);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          resources: [
            { title: 'Base de données multimodale théorique des réseaux au format NeTEx', format: 'zip', url: netexUrl, last_modified: '2026-12-17T14:38:49Z' },
            { title: 'Base de données multimodale théorique des réseaux au format GTFS', format: 'zip', url: gtfsUrl, last_modified: '2026-12-17T14:40:26Z' },
            { title: 'Temps réel', format: 'gtfs-rt', url: 'https://proxy.transport.data.gouv.fr/resource/atoumod-gtfs-rt', last_modified: '2026-12-18T06:21:33Z' },
          ],
        }),
      };
    },
  });
  const urls = await window.ATLAS_GTFS_STOPS.urlsArchiveDepuisDataset(
    'https://www.data.gouv.fr/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands',
  );
  assert.deepEqual(urls, [gtfsUrl]);
  const encore = await window.ATLAS_GTFS_STOPS.urlsArchiveDepuisDataset(
    'https://www.data.gouv.fr/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands',
  );
  assert.deepEqual(encore, [gtfsUrl]);
  assert.equal(appels, 1, 'la résolution est mise en cache par jeu');
});

test('étape 52 — terrain : manifeste dynamique de la branche terrain-data, jamais d’URL de tuile en dur', () => {
  const source = read('public/atlas/terrain-dem.js');
  assert.match(source, /BRANCHE_TERRAIN = 'terrain-data'/);
  assert.match(source, /git\/ref\/heads\/\$\{BRANCHE_TERRAIN\}/);
  assert.match(source, /git\/trees\/\$\{encodeURIComponent\(sha\)\}\?recursive=1/);
  assert.match(source, /publiees\.has\(/);
  assert.match(source, /const ordre = view\.lonSpan > 0\.6 \? \[9, 7\] : NIVEAUX_TERRAIN/);
  assert.ok(!/t11_\d+_\d+\.png/.test(source), 'aucun nom de tuile en dur');
});

test('étape 52 — AIS : boîtes bornées à 400 deg² et 2 flux, dépassement chiffré sans troncature silencieuse', () => {
  assert.equal(AISSTREAM_LIMITE_FOURNISSEUR.surfaceMaxDeg2, 400);
  assert.equal(AISSTREAM_LIMITE_FOURNISSEUR.fluxMax, 2);
  assert.equal(AISSTREAM_LIMITE_FOURNISSEUR.messagesParSecondeMax, 50);
  const decoupees = decouperBoiteAis([[-90, -180], [90, 180]]);
  assert.equal(decoupees.length, 162, 'monde découpé en 18 × 9 boîtes de 20° × 20°');
  for (const [[sud, ouest], [nord, est]] of decoupees) {
    assert.ok((nord - sud) * (est - ouest) <= 400 + 1e-6);
  }
  const borne = bornerBoitesAis([[[-90, -180], [90, 180]]]);
  assert.equal(borne.boitesRetenues, 2);
  assert.equal(borne.boitesIgnorees, 160);
  assert.equal(borne.surfaceDemandeeDeg2, 64800);
  assert.equal(borne.surfaceSouscriteDeg2, 800);
  assert.equal(borne.surfaceIgnoreeDeg2, 64000);
  const deux = bornerBoitesAis([[[41, -6], [61, 14]], [[31, -20], [51, 0]]]);
  assert.equal(deux.boitesRetenues, 2);
  assert.equal(deux.boitesIgnorees, 0);
  assert.equal(deux.surfaceSouscriteDeg2, 800);
  assert.deepEqual(bornerBoitesAis([[[100, 0], [0, 10]]]).boites, [], 'boîte invalide écartée');
});

test('étape 52 — AIS : repli Digitraffic sans clé normalisé au format lignes AIS, échec explicite', async () => {
  const payload = {
    features: [
      {
        mmsi: 209624000,
        geometry: { type: 'Point', coordinates: [23.926943, 60.015453] },
        properties: { sog: 0, cog: 126.5, heading: 318, timestampExternal: 1797584393786 },
      },
      { mmsi: 1, geometry: { coordinates: [0, 0] }, properties: {} },
    ],
  };
  const repli = await fetchDigitrafficAis({
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => payload }),
  });
  assert.equal(repli.rows.length, 2);
  assert.equal(repli.rows[0].mmsi, '209624000');
  assert.equal(repli.rows[0].lat, 60.015453);
  assert.equal(repli.rows[0].lon, 23.926943);
  assert.equal(repli.rows[0].speed, 0);
  assert.equal(repli.rows[0].course, 126.5);
  assert.equal(repli.rows[0].heading, 318);
  assert.equal(new Date(repli.newestPositionAt).getTime(), 1797584393786);
  assert.match(repli.source, /Digitraffic/);
  assert.match(repli.couverture.limite, /France|françaises/);
  await assert.rejects(
    fetchDigitrafficAis({ fetchImpl: async () => ({ ok: false, status: 503 }) }),
    /HTTP 503/,
  );
});

test('étape 52 — Token Harbor : limites 60/min et 1 800/h exportées, 429 nul jamais renvoyé sans repli', async () => {
  assert.equal(AI_TOKENHARBOR_LIMITS.freeRequestsPerMinute, 60);
  assert.equal(AI_TOKENHARBOR_LIMITS.freeRequestsPerHour, 1800);
  assert.match(AI_TOKENHARBOR_LIMITS.docsUrl, /tokenharbor\.ai\/docs\/api\/rate-limits/);
  assert.deepEqual(AI_KEYLESS_PROVIDERS.map((p) => p.id), ['kilo-gateway', 'apiaifree']);

  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, model: options.body ? JSON.parse(options.body).model : null, auth: options.headers?.Authorization || null });
    if (target.startsWith('https://ai-gateway.kilo.ai')) {
      return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '3' } });
    }
    if (target.startsWith('https://api.apiaifree.com')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"reponse":"ok"}' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('inattendu', { status: 500 });
  };
  const repli = await appelerInsightSansCle([{ role: 'user', content: 'Test' }], { fetchImpl, timeoutMs: 3000 });
  assert.equal(repli.ok, true);
  assert.equal(repli.provider.id, 'apiaifree');
  assert.equal(repli.attempts.length, 2);
  assert.equal(repli.attempts[0].code, 'RATE_LIMITED');
  assert.equal(repli.attempts[1].ok, true);
  assert.equal(calls[0].auth, null, 'le repli sans clé n’envoie aucun Bearer');
  assert.ok(calls.every((c) => c.model));

  const echec = await appelerInsightSansCle([{ role: 'user', content: 'Test' }], {
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'limite' } }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '12' } }),
    timeoutMs: 3000,
  });
  assert.equal(echec.ok, false);
  assert.equal(echec.attempts.length, 2);
  assert.ok(echec.error);

  // Le 429 partagé porte désormais les limites chiffrées, sans jamais inclure la clé.
  const partage = await posterChatCompletion(
    { id: 'tokenharbor', label: 'Token Harbor', baseUrl: 'https://tokenharbor.ai/v1', model: 'deepseek-v4.1-flash:free', free: true, dynamicFreeModel: true, key: 'secret-test' },
    { messages: [{ role: 'user', content: 'Bonjour' }] },
    { fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '4' } }) },
  );
  assert.equal(partage.code, 'RATE_LIMITED');
  assert.equal(partage.retryAfterSeconds, 4);
  assert.equal(partage.limitesFournisseur.freeRequestsPerMinute, 60);
  assert.ok(!JSON.stringify(partage).includes('secret-test'));
  assert.match(partage.error, /60 requêtes\/minute et 1 800\/heure/);
});

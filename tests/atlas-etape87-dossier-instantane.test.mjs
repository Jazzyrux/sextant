import test from 'node:test';
import assert from 'node:assert/strict';
import { repondreConstructibilite, effacerCacheConstructibilite, prechaufferTranche, CACHE_TTL_MS, CACHE_VERSION } from '../scripts/atlas-constructibilite.mjs';

const CODE = '24999';
const gz = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });
const parcelle = (id, lon, lat, contenance) => ({
  type: 'Feature',
  properties: { id, section: 'ZP', numero: id.slice(-4), contenance },
  geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.001, lat], [lon + 0.001, lat + 0.001], [lon, lat + 0.001], [lon, lat]]] },
});
const ZONE_POLY = { type: 'Polygon', coordinates: [[[1.0, 45.0], [1.03, 45.0], [1.03, 45.01], [1.0, 45.01], [1.0, 45.0]]] };
function packTest() {
  return {
    dept: '24', readAt: '2026-12-24T00:00:00.000Z',
    constructibilite: { meta: { source: 'Etalab cadastre + API Carto GPU (IGN)', date: '2026-12-24' }, communes: { [CODE]: {
      code: CODE, nom: 'Commune-Test', dept: '24',
      parcelles: { total: 2, medianeM2: 4500, maxM2: 5000, totalM2: 9000, auDessusSeuil: 2, seuil: 3000, bbox: [1.0, 45.0, 1.021, 45.001], source: 'Cadastre Etalab (DGFiP)', url: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/24/24999/cadastre-24999-parcelles.json.gz', date: '2026-12-24' },
      zones: { publie: true, repartition: { U: { parcelles: 2, surfaceM2: 9000 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 } }, parcellesAssignees: 2, source: 'API Carto GPU (IGN)', date: '2026-12-24' },
    } } },
    meta: {},
  };
}
function makeEnv({ cache = null } = {}) {
  const calls = { fetch: [], assets: [] };
  const files = {
    '/atlas/referentiels/officiel/officiel-24.json': packTest(),
    '/atlas/referentiels/contraintes/monuments-24.json': { dept: '24', writtenAt: '2026-12-15', points: [[45.0001, 1.0001, 'château · Commune-Test (Dordogne)']] },
    '/atlas/referentiels/contraintes/sites-24.json': { dept: '24', readAt: '2026-12-24', sites: [] },
    '/atlas/referentiels/contraintes/ppr-24.json': { schema: 1, dept: '24', ok: true, fetchedAt: '2026-12-24T00:00:00.000Z', date: '2026-12-24', nextPass: '2026-12-31', count: 0, layers: [], features: [], source: { nom: 'Packs PPR précalculés', url: 'https://www.georisques.gouv.fr/services' }, cadastreWfs: { url: 'https://data.geopf.fr/wfs/ows', couche: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', champId: 'idu', champCommune: 'code_insee' } },
    '/atlas/referentiels/couverture.json': { date: '2026-12-25', dimensions: Object.fromEntries(['commune', 'zonage', 'ppr', 'parcellaire', 'verdicts', 'monuments', 'sites'].map((k) => [k, { nonCouverts: [] }])) },
  };
  const env = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; calls.assets.push(p); if (files[p]) return gz(files[p]); return new Response('not found', { status: 404 }); } } };
  if (cache) env.AI_SESSIONS = cache;
  const fetchImpl = async (url) => {
    calls.fetch.push(String(url));
    if (String(url).includes('PARCELLAIRE|parcelle') && String(url).includes('GetFeature') && !String(url).includes('zone_urba')) {
      return gz({ type: 'FeatureCollection', features: [parcelle('24999000ZP0001', 1.0, 45.0, 5000), parcelle('24999000ZP0002', 1.02, 45.0, 4000)].map((f) => ({ ...f, properties: { ...f.properties, code_insee: CODE, idu: f.properties.id } })) });
    }
    if (String(url).includes('PARCELLAIRE') && !String(url).includes('zone_urba')) {
      return gz({ type: 'FeatureCollection', features: [parcelle('24999000ZP0001', 1.0, 45.0, 5000), parcelle('24999000ZP0002', 1.02, 45.0, 4000)].map((f) => ({ ...f, properties: { ...f.properties, code_insee: CODE, idu: f.properties.id } })) });
    }
    if (String(url).includes('zone_urba')) return gz({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'UB', typezone: 'U', libelong: 'zone urbaine', partition: 'DU_242400000', datvalid: '20261001' }, geometry: ZONE_POLY }] });
    throw new Error(`URL inattendue ${url}`);
  };
  return { env, fetchImpl, calls };
}
const dossier = { bestCode: CODE, rows: [{ code: CODE, nom: 'Commune-Test', dept: '24', population: 321, centre: { lat: 45.0, lon: 1.0 } }] };
function fakeCache() {
  const store = new Map();
  return {
    store,
    cache: {
      get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null),
      put: async (k, v) => { store.set(k, v); },
      delete: async (k) => { store.delete(k); },
      list: async ({ prefix } = {}) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix || '')).map((key) => ({ key })), truncated: false }),
    },
  };
}

test('étape 87 : premier écran utile — coeur (commune, couverture, parcelles) arrive avant les dimensions lentes', async () => {
  const { env, fetchImpl } = makeEnv();
  const events = [];
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/', onEvent: (nom, data) => events.push({ nom, data }) });
  assert.equal(r.ok, true);
  const noms = events.map((e) => e.nom);
  const iCoeur = noms.indexOf('coeur');
  assert.ok(iCoeur >= 0, 'événement coeur émis');
  const iVerdicts = events.findIndex((e) => e.nom === 'dimension' && e.data.id === 'verdicts' && e.data.etat === 'ok');
  assert.ok(iVerdicts > iCoeur, 'les verdicts arrivent après le premier écran');
  const coeur = events[iCoeur].data;
  assert.equal(coeur.commune.code, CODE);
  assert.equal(coeur.commune.population, 321);
  assert.equal(coeur.commune.lat, 45);
  assert.equal(coeur.parcelles.total, 2);
  assert.equal(coeur.parcelles.auDessusSeuil, 2);
  assert.match(coeur.couverture.ligne, /Couverture 2026-12-25/);
  assert.ok(coeur.premierEcranMs >= 0);
  assert.ok(events.some((e) => e.nom === 'meta' && e.data.ttlMs === CACHE_TTL_MS));
  assert.ok(events.some((e) => e.nom === 'dimension' && e.data.id === 'ppr' && e.data.etat === 'ok'));
  assert.ok(events.some((e) => e.nom === 'dimension' && e.data.id === 'sites' && e.data.etat === 'ok'));
  assert.ok(events.some((e) => e.nom === 'dimension' && e.data.id === 'verdicts' && e.data.etat === 'ok'));
  assert.ok(events.some((e) => e.nom === 'dimension' && e.data.id === 'budget' && e.data.etat === 'ok'));
  assert.deepEqual(Object.keys(r.cacheDimensions).sort(), ['commune', 'monuments', 'parcellaire', 'ppr', 'sites', 'verdicts', 'zonage']);
  for (const [dim, info] of Object.entries(r.cacheDimensions)) {
    assert.equal(info.cle, `atlas-constructibilite/${CACHE_VERSION}/${CODE}/${dim}.json`);
    assert.equal(info.ttlMs, CACHE_TTL_MS);
    assert.ok(Date.parse(info.luLe) > 0);
    assert.ok(info.ageMs >= 0);
  }
});

test('étape 87 : cache chaud par dimension — deuxième appel sans pack ni WFS, âge du cache et date de lecture', async () => {
  const { store, cache } = fakeCache();
  const first = makeEnv({ cache });
  const cold = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: first.env, fetchImpl: first.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(cold.cache, 'R2 (écriture)');
  const second = makeEnv({ cache });
  const events = [];
  const warm = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: second.env, fetchImpl: second.fetchImpl, requestUrl: 'https://atlas.test/', onEvent: (nom, data) => events.push({ nom, data }) });
  assert.equal(warm.cache, 'R2 (lecture)');
  assert.equal(warm.sousRequetes, 0, 'aucune sous-requête réseau à chaud');
  assert.ok(!second.calls.assets.some((p) => /officiel|contraintes/.test(p)), `aucun pack relu depuis les assets : ${JSON.stringify(second.calls.assets)}`);
  assert.ok(events.some((e) => e.nom === 'coeur'));
  assert.equal(warm.cacheDimensions.ppr.origine, 'R2');
  assert.equal(warm.cacheDimensions.ppr.frais, true);
  assert.equal(warm.cacheDimensions.ppr.luLe, cold.cacheDimensions.ppr.luLe);
  assert.ok(warm.cacheDimensions.ppr.ageMs >= 0);
  assert.ok(warm.premierEcranMs <= cold.premierEcranMs + 50, 'premier écran chaud au moins aussi rapide');
  assert.equal(warm.changement.apres.id, '24999000ZP0002');
  assert.ok(warm.texte.includes('Changement de décision'));
  assert.equal([...store.keys()].filter((k) => k.startsWith(`atlas-constructibilite/${CACHE_VERSION}/${CODE}/`)).length, 7);
});

test('étape 87 : TTL dépassé — la donnée périmée est relue, jamais servie en silence (relecture datée)', async () => {
  const { store, cache } = fakeCache();
  const first = makeEnv({ cache });
  const cold = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: first.env, fetchImpl: first.fetchImpl, requestUrl: 'https://atlas.test/' });
  const key = `atlas-constructibilite/${CACHE_VERSION}/${CODE}/ppr.json`;
  const envl = JSON.parse(store.get(key));
  const old = new Date(Date.now() - CACHE_TTL_MS - 60000).toISOString();
  envl.fetchedAt = old; store.set(key, JSON.stringify(envl));
  const second = makeEnv({ cache });
  const again = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: second.env, fetchImpl: second.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(again.cache, 'R2 (écriture)', 'recalcul après péremption');
  assert.equal(again.cacheDimensions.ppr.relecture, true);
  assert.notEqual(again.cacheDimensions.ppr.luLe, cold.cacheDimensions.ppr.luLe);
  assert.ok(Date.parse(again.cacheDimensions.ppr.luLe) > Date.parse(old));
  const fresh = JSON.parse(store.get(key));
  assert.notEqual(fresh.fetchedAt, old);
  assert.ok(second.calls.assets.some((p) => /contraintes\/detail-24|contraintes\/ppr-24/.test(p)), 'source relue après TTL');
});

test('étape 87 : invalidation propre — effacerCache supprime les dimensions, l’ancien détail et les tuiles', async () => {
  const { store, cache } = fakeCache();
  const first = makeEnv({ cache });
  await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: first.env, fetchImpl: first.fetchImpl, requestUrl: 'https://atlas.test/' });
  store.set(`atlas-constructibilite/e80v5/${CODE}.json`, '{}');
  store.set(`atlas-constructibilite/tuiles/${CODE}/page-0.json`, '{}');
  const inv = await effacerCacheConstructibilite({ AI_SESSIONS: cache }, CODE);
  assert.equal(inv.ok, true);
  assert.equal([...store.keys()].filter((k) => (k.includes(`/${CODE}/`) || k.includes(`/${CODE}.json`)) && !k.includes('/demandes/')).length, 0);
  const second = makeEnv({ cache });
  const re = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000, effacerCache: true }, { env: second.env, fetchImpl: second.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(re.cache, 'R2 (écriture)', 'après invalidation, le dossier est relu et réécrit, jamais servi depuis l’ancien cache');
  assert.ok(re.cacheDimensions.ppr);
  assert.ok(second.calls.assets.some((p) => /officiel\/officiel-24\.json/.test(p)));
});

test('étape 87 : préchauffage par tranches avec reprise et journal, concurrence 1, communes demandées d’abord', async () => {
  const { store, cache } = fakeCache();
  const first = makeEnv({ cache });
  await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: first.env, fetchImpl: first.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.ok(store.has(`atlas-constructibilite/${CACHE_VERSION}/demandes/${CODE}.json`), 'commune réellement demandée enregistrée');
  const env = { ...makeEnv({ cache }).env, AI_SESSIONS: cache };
  const t1 = await prechaufferTranche(env, { limite: 2, pauseMs: 0, fetchImpl: makeEnv({ cache }).fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t1.ok, true);
  assert.equal(t1.tranche, 1);
  assert.equal(t1.resultats.length, 1);
  assert.equal(t1.resultats[0].code, CODE);
  assert.ok(t1.journal.cle.includes('prechauffage/journal.json'));
  assert.ok(store.has(`atlas-constructibilite/${CACHE_VERSION}/prechauffage/journal.json`));
  const t2 = await prechaufferTranche(env, { limite: 2, pauseMs: 0, fetchImpl: makeEnv({ cache }).fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t2.tranche, 2);
  assert.equal(t2.restantes, 0);
  const journal = JSON.parse(store.get(`atlas-constructibilite/${CACHE_VERSION}/prechauffage/journal.json`));
  assert.equal(journal.tranches, 2);
  assert.ok(Array.isArray(journal.entrees) && journal.entrees.length >= 1);
  assert.ok(journal.derniereTranche.dureeMs >= 0);
});

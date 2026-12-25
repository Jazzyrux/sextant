import test from 'node:test';
import assert from 'node:assert/strict';
import { repondreConstructibilite, CACHE_VERSION } from '../scripts/atlas-constructibilite.mjs';

const CODE = '24999';
const gz = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const dossier = { bestCode: CODE, rows: [{ code: CODE, nom: 'Commune-Test', dept: '24', population: 321, centre: { lat: 45.0, lon: 1.0 } }] };
const COUVERTURE = { date: '2026-12-25', dimensions: Object.fromEntries(['commune', 'zonage', 'ppr', 'parcellaire', 'verdicts', 'monuments', 'sites'].map((k) => [k, { nonCouverts: [] }])) };
const AGREGAT = { dept: '24', meta: { source: 'Etalab + GPU', date: '2026-12-24' }, communes: { [CODE]: { code: CODE, nom: 'Commune-Test', dept: '24', population: 321, parcelles: { total: 2, medianeM2: 4500, maxM2: 5000, totalM2: 9000, auDessusSeuil: 2, seuil: 3000, bbox: [1.0, 45.0, 1.021, 45.001], source: 'Cadastre Etalab (DGFiP)', url: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/24/24999/cadastre-24999-parcelles.json.gz', date: '2026-12-24' }, zones: { publie: true, repartition: { U: { parcelles: 2, surfaceM2: 9000 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 } }, parcellesAssignees: 2, source: 'API Carto GPU (IGN)', date: '2026-12-24' } } } };
const INDEX = {
  schema: 'atlas-index-contraintes-v88', dept: '24', date: '2026-12-25',
  ppr: { lu: true, source: 'Packs PPR précalculés (source Géorisques)', url: 'https://www.georisques.gouv.fr/services', couche: 'PPR', couchesDecouvertes: ['PPR'], count: 0, communes: 0, risques: [], date: '2026-12-24', nextPass: '2026-12-31', chemin: '/atlas/referentiels/contraintes/ppr-24.json' },
  monuments: { present: true, source: 'Base Mérimée (POP, ministère de la Culture)', date: '2026-12-15', points: 1, chemin: '/atlas/referentiels/contraintes/monuments-24.json' },
  sites: { present: true, source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: '2026-12-24', total: 0, perimetres: 0, echantillon: [], chemin: '/atlas/referentiels/contraintes/sites-24.json' },
};
function packTest() {
  const detail = {
    ok: true,
    commune: { code: CODE, nom: 'Commune-Test', dept: '24', lat: 45, lon: 1, population: 321 }, date: '2026-12-25', seuil: 3000,
    parcelles: { total: 2, medianeM2: 4500, maxM2: 5000, totalM2: 9000, auDessusSeuil: 2, seuil: 3000, source: 'Etalab / DGFiP — cadastre', url: 'https://cadastre.data.gouv.fr/x', date: '2026-12-25', echelle: 'parcelle cadastrale' },
    zones: { publie: true, precalcule: true, source: 'Pack constructibilité précalculé (API Carto GPU / IGN)', url: 'https://gpu', date: '2026-12-24', tronque: false, zonesCount: 1, parcellesAssignees: 2, repartition: { U: { parcelles: 2, surfaceM2: 9000 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 } } },
    ppr: { lu: true, source: 'Packs PPR précalculés (source Géorisques)', url: 'https://www.georisques.gouv.fr/services', couche: 'PPR', couchesDecouvertes: ['PPR'], features: 0, communes: 0, risques: [], date: '2026-12-24', note: '0 emprise', nextPass: '2026-12-31', chemin: '/atlas/referentiels/contraintes/ppr-24.json' },
    sourcesContraintes: [
      { nom: 'Packs PPR précalculés (source Géorisques)', ok: true, publie: true, date: '2026-12-24', chemin: '/atlas/referentiels/contraintes/ppr-24.json' },
      { nom: 'Base Mérimée (POP, ministère de la Culture)', ok: true, publie: true, date: '2026-12-15', chemin: '/atlas/referentiels/contraintes/monuments-24.json' },
      { nom: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', ok: true, publie: true, date: '2026-12-24', chemin: '/atlas/referentiels/contraintes/sites-24.json' },
    ],
    sites: { source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: '2026-12-24', total: 0, perimetres: 0, echantillon: [] },
    contraintes: [], contraintesCommune: [],
    classementAvant: [{ id: '24999000ZP0001', section: 'ZP', numero: '0001', contenance: 5000, lat: 45.0001, lon: 1.0001, zone: 'U', zoneType: 'U', contraintes: [], exclue: false, verdict: { statut: 'constructible', libelle: 'constructible', raison: 'aucune contrainte dans les sources publiées lues (monuments, sites, PPR)', sources: [] } }],
    classement: [], verdicts: { '24999000ZP0001': 'constructible' }, exclus: [], changement: null,
    polygones: { zones: [], parcelles: [] }, detailComplet: true, parcellesLues: 2, blocages: [],
  };
  return { schema: 'atlas-dossier-pack-v88', code: CODE, dept: '24', date: '2026-12-25', seuil: 3000, detail };
}
function makeEnv({ cache = null, pack = true, indexC = true } = {}) {
  const calls = { fetch: [], assets: [] };
  const files = {
    '/atlas/referentiels/couverture.json': COUVERTURE,
    '/atlas/referentiels/constructibilite/agregat-24.json': AGREGAT,
    [`/atlas/referentiels/constructibilite/packs-index-24.json`]: { schema: 'atlas-dossier-packs-index-v88', dept: '24', date: '2026-12-25', communes: { [CODE]: { code: CODE, verdicts: true } } },
    [`/atlas/referentiels/constructibilite/packs/24/${CODE}.json`]: packTest(),
    '/atlas/referentiels/contraintes/index-24.json': INDEX,
  };
  const env = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; calls.assets.push(p); if (pack && files[p]) return gz(files[p]); if (indexC && p === '/atlas/referentiels/contraintes/index-24.json') return gz(INDEX); if (p === '/atlas/referentiels/couverture.json' || p === '/atlas/referentiels/constructibilite/agregat-24.json') return gz(files[p]); return new Response('not found', { status: 404 }); } } };
  if (cache) env.AI_SESSIONS = cache;
  const fetchImpl = async (url) => { calls.fetch.push(String(url)); throw new Error(`aucun appel réseau attendu en mode pack : ${url}`); };
  return { env, fetchImpl, calls };
}
function fakeCache(delai = 0) {
  const store = new Map();
  return {
    store,
    cache: {
      get: async (k) => { if (delai) await new Promise((r) => setTimeout(r, delai)); return store.has(k) ? { text: async () => store.get(k) } : null; },
      put: async (k, v) => { if (delai) await new Promise((r) => setTimeout(r, delai)); store.set(k, v); },
      delete: async (k) => { store.delete(k); },
      list: async ({ prefix } = {}) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix || '')).map((key) => ({ key })), truncated: false }),
    },
  };
}

test('étape 88 : requête normale — le pack précalculé assemble le dossier sans WFS, sans GPU et sans pack lourd', async () => {
  const { env, fetchImpl, calls } = makeEnv();
  const events = [];
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/', autoriserDirect: false, onEvent: (nom, data) => events.push({ nom, data }) });
  assert.equal(r.ok, true);
  assert.equal(r.cache.startsWith('pack précalculé'), true);
  assert.equal(r.classementAvant.length, 1);
  assert.equal(r.classementAvant[0].verdict.statut, 'constructible');
  assert.equal(calls.fetch.length, 0, 'aucun appel réseau');
  assert.equal(calls.assets.some((p) => /contraintes\/detail-|contraintes\/ppr-|contraintes\/sites-|contraintes\/monuments-/.test(p)), false, 'aucun pack de détail lourd relu');
  assert.equal(calls.assets.some((p) => p.includes(`packs/24/${CODE}.json`)), true, 'pack dossier lu');
  assert.ok(r.etapes && Number.isFinite(r.etapes.packMs), 'durées par étape présentes');
  assert.ok(events.find((e) => e.nom === 'coeur'));
  const v = events.filter((e) => e.nom === 'dimension' && e.data.id === 'verdicts').at(-1);
  assert.equal(v.data.etat, 'ok');
});

test('étape 88 : sans pack — repli daté (source absente, URL, code HTTP, raison, date), aucun appel direct, aucune dimension muette', async () => {
  const { env, fetchImpl, calls } = makeEnv({ pack: false, indexC: true });
  const events = [];
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/', autoriserDirect: false, onEvent: (nom, data) => events.push({ nom, data }) });
  assert.equal(r.ok, true);
  assert.equal(r.classementAvant.length, 0);
  assert.ok(r.repliVerdicts, 'repli verdicts daté présent');
  assert.equal(r.repliVerdicts.etat, 'bloque');
  assert.equal(r.repliVerdicts.date, new Date().toISOString().slice(0, 10));
  assert.ok(r.repliVerdicts.url.includes('cadastre.data.gouv.fr'));
  assert.equal(r.repliVerdicts.codeHttp, 404, 'code HTTP du pack absent');
  assert.match(r.repliVerdicts.raison, /source absente.*pack dossier/);
  assert.equal(r.parcelles.total, 2, 'parcellaire précalculé servi');
  assert.equal(r.ppr.lu, true, 'PPR depuis index léger');
  assert.equal(calls.fetch.length, 0, 'aucun appel réseau');
  assert.equal(calls.assets.some((p) => /contraintes\/detail-/.test(p)), false, 'pack de détail lourd jamais relu');
  for (const id of ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts', 'budget']) {
    const last = events.filter((e) => e.nom === 'dimension' && e.data.id === id).at(-1);
    assert.ok(last && ['ok', 'bloque'].includes(last.data.etat), `dimension ${id} servie ou bloquée datée`);
    assert.ok(last.data.heure || last.data.date || last.data.raison || id === 'budget', `dimension ${id} datée`);
  }
  const pprEvent = events.filter((e) => e.nom === 'dimension' && e.data.id === 'ppr').at(-1);
  assert.equal(pprEvent.data.etat, 'ok');
});

test('étape 88 : lectures indépendantes en parallèle — les 7 dimensions du cache sont demandées avant le coeur', async () => {
  const { cache } = fakeCache(40);
  const { env, fetchImpl } = makeEnv({ cache, pack: false });
  const ordre = [];
  const get0 = cache.get;
  cache.get = async (k) => { ordre.push({ k, t: Date.now() }); return get0(k); };
  const events = [];
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/', effacerCache: true, autoriserDirect: false, onEvent: (nom, data) => { events.push({ nom, data, t: Date.now() }); } });
  assert.equal(r.ok, true);
  const coeur = events.find((e) => e.nom === 'coeur');
  const dims = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts'];
  for (const d of dims) assert.ok(ordre.some((o) => o.k.endsWith(`/${d}.json`)), `lecture ${d} demandée`);
  const dernier = Math.max(...ordre.filter((o) => dims.some((d) => o.k.endsWith(`/${d}.json`))).map((o) => o.t));
  assert.ok(coeur && dernier <= coeur.t + 5, 'toutes les lectures de dimensions partent avant l’émission du coeur');
  assert.ok(r.etapes.dimsCacheMs >= 0);
});

test('étape 88 : un pack d’une autre commune n’est jamais servi (repli daté)', async () => {
  const { env, fetchImpl } = makeEnv({ pack: true, indexC: true });
  const autre = packTest(); autre.code = '24998'; autre.detail.commune.code = '24998';
  const env2 = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; if (p.includes(`packs/24/${CODE}.json`)) return gz(autre); if (p.includes('packs-index-24.json')) return gz({ date: '2026-12-25', communes: { [CODE]: { code: CODE } } }); return env.ASSETS.fetch(req); } } };
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt de 3 000 m²', dossier, seuil: 3000 }, { env: env2, fetchImpl, requestUrl: 'https://atlas.test/', autoriserDirect: false });
  assert.equal(r.ok, true);
  assert.equal(r.classementAvant.length, 0, 'aucun candidat d’une autre commune');
  assert.ok(r.repliVerdicts, 'repli daté utilisé');
  assert.equal(r.commune.code, CODE);
});

test('étape 88 : préchauffage — les tranches assemblent depuis les packs et le journal R2 reprend', async () => {
  const { store, cache } = fakeCache();
  store.set(`atlas-constructibilite/${CACHE_VERSION}/demandes/${CODE}.json`, JSON.stringify({ code: CODE, nom: 'Commune-Test', dept: '24', derniereDemande: '2026-12-25T00:00:00.000Z' }));
  const { env, fetchImpl } = makeEnv({ cache, pack: true });
  const { prechaufferTranche, etatPrechauffage } = await import('../scripts/atlas-constructibilite.mjs');
  const etat = await etatPrechauffage(env);
  assert.equal(etat.ok, true);
  assert.ok(etat.restantes.includes(CODE));
  const t = await prechaufferTranche(env, { limite: 1, pauseMs: 0, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t.ok, true);
  assert.equal(t.restantes, 0);
  assert.equal(t.resultats[0].code, CODE);
  assert.match(t.resultats[0].cache, /pack précalculé/);
});

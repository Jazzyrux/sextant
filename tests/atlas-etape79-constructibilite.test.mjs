import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { repondreConstructibilite, dimensionConstructibilite } from '../scripts/atlas-constructibilite.mjs';

const CODE = '24999';
const gz = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });

function parcelle(id, lon, lat, contenance) {
  return {
    type: 'Feature',
    properties: { id, section: 'ZP', numero: id.slice(-4), contenance },
    geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.001, lat], [lon + 0.001, lat + 0.001], [lon, lat + 0.001], [lon, lat]]] },
  };
}
const ZONE_POLY = { type: 'Polygon', coordinates: [[[1.0, 45.0], [1.03, 45.0], [1.03, 45.01], [1.0, 45.01], [1.0, 45.0]]] };

function packTest(zonesPublie) {
  return {
    dept: '24', readAt: '2026-12-24T00:00:00.000Z',
    constructibilite: { meta: { source: 'Etalab cadastre + API Carto GPU (IGN)', date: '2026-12-24' }, communes: { [CODE]: {
      code: CODE, nom: 'Commune-Test', dept: '24',
      parcelles: { total: 2, medianeM2: 4500, maxM2: 5000, totalM2: 9000, auDessusSeuil: 2, seuil: 3000, bbox: [1.0, 45.0, 1.021, 45.001], source: 'Cadastre Etalab (DGFiP)', url: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/24/24999/cadastre-24999-parcelles.json.gz', date: '2026-12-24' },
      zones: zonesPublie ? { publie: true, raison: null, repartition: { U: { parcelles: 2, surfaceM2: 9000 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 } }, parcellesAssignees: 2, source: 'API Carto GPU (IGN)', date: '2026-12-24' } : { publie: false, raison: 'zones non précalculées', repartition: { U: { parcelles: 0, surfaceM2: 0 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 } }, parcellesAssignees: 0 },
    } } },
    meta: {},
  };
}
function makeEnv({ zonesPublie = true, cache = null } = {}) {
  const calls = { fetch: [], assets: [] };
  const files = {
    [`/atlas/referentiels/officiel/officiel-24.json`]: packTest(zonesPublie),
    [`/atlas/referentiels/contraintes/monuments-24.json`]: { dept: '24', writtenAt: '2026-12-15', points: [[45.0001, 1.0001, 'château · Commune-Test (Dordogne)']] },
    [`/atlas/referentiels/contraintes/sites-24.json`]: { dept: '24', readAt: '2026-12-24', sites: [] },
    [`/atlas/referentiels/contraintes/ppr-24.json`]: { schema: 1, dept: '24', ok: true, fetchedAt: '2026-12-24T00:00:00.000Z', date: '2026-12-24', nextPass: '2026-12-31', count: 0, layers: [], features: [], source: { nom: 'Packs PPR précalculés', url: 'https://www.georisques.gouv.fr/services' }, cadastreWfs: { url: 'https://data.geopf.fr/wfs/ows', couche: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle', champId: 'idu', champCommune: 'code_insee' } },
  };
  const env = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; calls.assets.push(p); if (files[p]) return gz(files[p]); return new Response('not found', { status: 404 }); } } };
  if (cache) env.AI_SESSIONS = cache;
  const fetchImpl = async (url, opts) => {
    calls.fetch.push(String(url));
    if (String(url).includes('cadastre-')) return gz({ type: 'FeatureCollection', features: [parcelle('24999000ZP0001', 1.0, 45.0, 5000), parcelle('24999000ZP0002', 1.02, 45.0, 4000)] });
    if (String(url).includes('data.geopf.fr/wfs/ows') && /GetFeature/i.test(String(url)) && /PARCELLAIRE|parcelle/i.test(String(url)) && !String(url).includes('zone_urba')) {
      return gz({ type: 'FeatureCollection', features: [parcelle('24999000ZP0001', 1.0, 45.0, 5000), parcelle('24999000ZP0002', 1.02, 45.0, 4000)].map((f) => ({ ...f, properties: { ...f.properties, code_insee: CODE, idu: f.properties.id } })) });
    }
    if (String(url).includes('zone_urba')) {
      if (!zonesPublie) return gz({ type: 'FeatureCollection', features: [] });
      return gz({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'UB', typezone: 'U', libelong: 'zone urbaine', partition: 'DU_242400000', datvalid: '20261001' }, geometry: ZONE_POLY }] });
    }
    throw new Error(`URL inattendue ${url}`);
  };
  return { env, fetchImpl, calls };
}
const dossier = { bestCode: CODE, rows: [{ code: CODE, nom: 'Commune-Test', dept: '24', centre: { lat: 45.0, lon: 1.0 } }] };

test('étape 79 : meilleure parcelle exclue par des abords de monument → le classement change, source et date écrites', async () => {
  const { env, fetchImpl, calls } = makeEnv({ zonesPublie: true });
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt sur un tènement d’au moins 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(r.ok, true);
  assert.ok(r.sousRequetes <= 10, `budget ${r.sousRequetes}`);
  assert.equal(r.zones.publie, true);
  assert.equal(r.zones.repartition.U.parcelles, 2);
  assert.equal(r.classementAvant[0].id, '24999000ZP0001');
  assert.equal(r.classementAvant[0].exclue, true);
  assert.equal(r.classement[0].id, '24999000ZP0002');
  assert.ok(r.changement, 'changement écrit');
  assert.equal(r.changement.avant.id, '24999000ZP0001');
  assert.equal(r.changement.apres.id, '24999000ZP0002');
  assert.match(r.changement.raison, /monument_abords/);
  assert.match(r.changement.raison, /Base Mérimée/);
  assert.match(r.changement.raison, /2026-12-15/);
  assert.ok(r.contraintes.some((c) => c.type === 'monument_abords' && c.distanceM <= 500 && c.rayonM === 500 && c.source.includes('Mérimée')));
  assert.equal(r.contraintesCommune.length, 0, 'aucun appel Géorisques GASPAR à la demande');
  assert.equal(r.ppr.lu, true);
  assert.ok(!calls.fetch.some((u) => /georisques\.gouv\.fr/.test(u)), 'aucun appel Géorisques dans le Worker');
  assert.ok(r.calls === undefined);
  assert.ok(r.comptes.journal.some((j) => /zonage GPU \(pack précalculé\)/.test(j.libelle) && j.ok));
  assert.ok(!calls.fetch.some((u) => /zone_urba/.test(u)), 'zonage servi par le pack, pas le WFS live');
  assert.equal(r.zones.precalcule, true);
  assert.ok(calls.assets.some((p) => /contraintes\/monuments-24\.json/.test(p)));
  assert.ok(r.texte.includes('Changement de décision'));
  assert.ok(r.texte.includes('Échelle') || r.parcelles.echelle.includes('parcelle'));
});

test('étape 79 : zonage non publié → dit avec raison, repli écrit, aucune zone inventée', async () => {
  const { env, fetchImpl } = makeEnv({ zonesPublie: false });
  const r = await repondreConstructibilite({ question: 'Choisir une parcelle ≥ 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(r.ok, true);
  assert.equal(r.zones.publie, false);
  assert.ok(r.zones.raison && r.zones.raison.length > 5);
  assert.ok(r.zones.repli);
  assert.equal(r.zones.parcellesAssignees, 0);
  assert.ok(r.classement.every((c) => c.zone == null), 'aucune zone inventée');
  assert.ok(r.sousRequetes <= 10);
  assert.ok(r.texte.includes('Zonage non publié pour cette commune'));
});

test('étape 79 : cache R2 — la deuxième invocation lit le détail sans relire cadastre, WFS ni Géorisques', async () => {
  const store = new Map();
  const cache = { get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null), put: async (k, v) => { store.set(k, v); } };
  const first = makeEnv({ zonesPublie: true, cache });
  const r1 = await repondreConstructibilite({ question: 'tènement ≥ 3 000 m²', dossier, seuil: 3000 }, { env: first.env, fetchImpl: first.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.match(r1.cache, /R2 \(écriture\)/);
  for (const dim of ['commune', 'parcellaire', 'ppr', 'monuments', 'sites', 'zonage', 'verdicts']) {
    assert.ok(store.has(`atlas-constructibilite/v87/${CODE}/${dim}.json`), `cache par dimension ${dim}`);
  }
  assert.ok(!store.has(`atlas-constructibilite/e80v5/${CODE}.json`), 'plus de cache monolithique sans TTL');
  const second = makeEnv({ zonesPublie: true, cache });
  const r2 = await repondreConstructibilite({ question: 'tènement ≥ 3 000 m²', dossier, seuil: 3000 }, { env: second.env, fetchImpl: second.fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.match(r2.cache, /R2 \(lecture\)/);
  assert.equal(second.calls.fetch.length, 0, 'aucun appel réseau hors pack');
  assert.equal(r2.cacheDimensions.ppr.cle, `atlas-constructibilite/v87/${CODE}/ppr.json`);
  assert.ok(r2.cacheDimensions.ppr.ttlMs > 0);
  assert.ok(Number.isFinite(r2.cacheDimensions.ppr.luLe ? Date.parse(r2.cacheDimensions.ppr.luLe) : NaN));
  assert.ok(r2.cacheDimensions.ppr.ageMs >= 0);
  assert.ok(r2.sousRequetes <= 10);
  assert.equal(r2.changement.apres.id, '24999000ZP0002');
});

test('étape 79 : agrégats précalculés France entière et dimension statique dans le pack officiel (zéro sous-requête)', () => {
  const d24 = JSON.parse(readFileSync('public/atlas/referentiels/constructibilite/agregat-24.json', 'utf8'));
  assert.ok(Object.keys(d24.communes).length >= 400, 'dept 24 précalculé');
  const cherval = d24.communes['24119'];
  assert.ok(cherval.parcelles.total > 0 && cherval.parcelles.medianeM2 > 0 && cherval.parcelles.maxM2 >= 3000);
  assert.equal(cherval.zones.publie, true, 'zonage précalculé pour Cherval');
  const pack = JSON.parse(readFileSync('public/atlas/referentiels/officiel/officiel-24.json', 'utf8'));
  assert.ok(pack.constructibilite?.communes?.['24119'], 'agrégat embarqué dans le pack officiel');
  assert.ok(pack.meta?.constructibilite?.source);
  const dim = dimensionConstructibilite(pack, '24119');
  assert.equal(dim.dimension, 'constructibilite');
  assert.ok(dim.parcelles.total > 0 && /parcelles/.test(dim.resume));
  const src = readFileSync('scripts/atlas-contexte-decisif.mjs', 'utf8');
  assert.ok(src.includes('dimensionConstructibilite(officiel?.data, lieu.code)'), 'dimension branchée sans appel réseau');
  assert.ok(src.includes('NASA POWER'), 'repli climatologie mensuelle réel pour les 4 communes sans maille départementale');
  assert.ok(src.includes('constat daté du'), 'raison datée pour les DROM-COM sans FiLoSoFi');
});

test('étape 79 : preuve du cas B2B Cherval fournie (JSON) avec parcelle exclue et repli', () => {
  const p = 'captures/e79-cas-cherval.json';
  assert.ok(existsSync(p));
  const r = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(r.commune.code, '24119');
  assert.equal(r.zones.publie, true);
  assert.ok(r.changement && r.changement.avant.id !== r.changement.apres.id);
  assert.match(r.changement.raison, /monument_abords/);
  assert.ok(r.sousRequetes <= 10);
});

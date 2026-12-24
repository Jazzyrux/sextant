import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { repondreConstructibilite } from '../scripts/atlas-constructibilite.mjs';
import { repondreInvestissement, mutationsDvf, chiffrerParcelle, choisirParcelle } from '../scripts/atlas-investissement.mjs';

const CODE = '24999';
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });

function parcelle(id, lon, lat, contenance) {
  return { type: 'Feature', properties: { id, section: 'ZP', numero: id.slice(-4), contenance }, geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.001, lat], [lon + 0.001, lat + 0.001], [lon, lat + 0.001], [lon, lat]]] } };
}
const PPR_POLY = { type: 'Polygon', coordinates: [[[1.0, 45.0], [1.01, 45.0], [1.01, 45.01], [1.0, 45.01], [1.0, 45.0]]] };
function envPpr({ sitesPublie = true } = {}) {
  const calls = { fetch: [], assets: [] };
  const files = {
    '/atlas/referentiels/officiel/officiel-24.json': { constructibilite: { meta: { source: 'Etalab', date: '2026-12-24' }, communes: { [CODE]: { code: CODE, nom: 'Commune-Test', dept: '24', parcelles: { total: 2, medianeM2: 4500, maxM2: 5000, auDessusSeuil: 2, seuil: 3000, bbox: [1.0, 45.0, 1.021, 45.001], source: 'Etalab', date: '2026-12-24' }, zones: { publie: true, repartition: { U: { parcelles: 2, surfaceM2: 9000 } }, parcellesAssignees: 2, source: 'GPU', date: '2026-12-24' } } } } },
    '/atlas/referentiels/contraintes/monuments-24.json': { dept: '24', writtenAt: '2026-12-15', points: [] },
  };
  if (sitesPublie) files['/atlas/referentiels/contraintes/sites-24.json'] = { dept: '24', readAt: '2026-12-24', sites: [] };
  const env = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; calls.assets.push(p); return files[p] ? json(files[p]) : new Response('not found', { status: 404 }); } } };
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url); calls.fetch.push(u);
    if (u.includes('data.gouv.fr/api/1/datasets')) return json({ data: [{ title: 'PPRN / PPRT France', resources: [{ format: 'wms', url: 'https://www.georisques.gouv.fr/services?SERVICE=WMS&REQUEST=GetCapabilities' }] }] });
    if (u.includes('georisques.gouv.fr/services') && u.includes('GetCapabilities')) return new Response('<WFS_Capabilities><Name>ms:PPRN_COMMUNE_RISQINOND_APPROUV</Name><Name>ms:PPRN_COMMUNE_MVT_APPROUV</Name></WFS_Capabilities>', { status: 200 });
    if (u.includes('georisques.gouv.fr/services') && u.includes('GetFeature')) return json({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { cod_nat: '24DDT20200001', lib_pprn: 'PPRi Dordogne', lib_risque: 'Inondation', lib_alea: 'Crue', cod_commune: CODE, lib_commune: 'Commune-Test', dat_approbation: '10-01-2020' }, geometry: PPR_POLY }] });
    if (u.includes('cadastre-')) return json({ type: 'FeatureCollection', features: [parcelle('24999000ZP0001', 1.0, 45.0, 5000), parcelle('24999000ZP0002', 1.02, 45.0, 4000)] });
    if (u.includes('zone_urba')) return json({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'UB', typezone: 'U', datvalid: '20261001' }, geometry: { type: 'Polygon', coordinates: [[[0.99, 44.99], [1.04, 44.99], [1.04, 45.01], [0.99, 45.01], [0.99, 44.99]]] } }] });
    if (u.includes('gaspar/risques')) return json({ risques_detail: [] });
    throw new Error(`URL inattendue ${u}`);
  };
  return { env, fetchImpl, calls };
}
const dossier = { bestCode: CODE, rows: [{ code: CODE, nom: 'Commune-Test', dept: '24', centre: { lat: 45.0, lon: 1.0 } }] };

test('étape 80 : PPR WFS réel — polygone couvre la parcelle, source/date/chemin écrits et verdict bloquée', async () => {
  const { env, fetchImpl } = envPpr();
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt ≥ 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(r.ok, true);
  assert.ok(r.sousRequetes <= 10, `budget ${r.sousRequetes}`);
  assert.equal(r.ppr.lu, true);
  assert.equal(r.ppr.couche, 'ms:PPRN_COMMUNE_RISQINOND_APPROUV');
  assert.ok(r.ppr.couchesDecouvertes.includes('ms:PPRN_COMMUNE_MVT_APPROUV'));
  const top = r.classementAvant.find((c) => c.id === '24999000ZP0001');
  const second = r.classementAvant.find((c) => c.id === '24999000ZP0002');
  assert.equal(top.verdict.statut, 'bloquee');
  assert.equal(top.contraintes[0].type, 'ppr_approuve');
  assert.match(top.contraintes[0].libelle, /PPRi Dordogne.*Inondation/);
  assert.equal(top.contraintes[0].date, '2020-01-10');
  assert.ok(top.contraintes[0].chemin.includes('WFS PPR'));
  assert.ok(top.contraintes[0].source.includes('Géorisques WFS'));
  assert.equal(second.verdict.statut, 'constructible');
  assert.equal(r.classement[0].id, '24999000ZP0002');
  assert.match(r.texte, /Verdict 24999000ZP0002 : \*\*constructible\*\*/);
  assert.match(r.texte, /PPR approuvés \(WFS Géorisques/);
});

test('étape 80 : source absente → « contraintes non publiées », jamais « libre » ni « constructible »', async () => {
  const { env, fetchImpl } = envPpr({ sitesPublie: false });
  const r = await repondreConstructibilite({ question: 'Choisir une parcelle ≥ 3 000 m²', dossier, seuil: 3000 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(r.ok, true);
  const second = r.classementAvant.find((c) => c.id === '24999000ZP0002');
  assert.equal(second.verdict.statut, 'contraintes_non_publiees');
  assert.equal(second.verdict.libelle, 'contraintes non publiées');
  assert.ok(second.verdict.raison.includes('jamais « libre »'));
  assert.notEqual(second.verdict.statut, 'constructible');
  assert.ok((r.blocages || []).some((b) => /sites classés/i.test(b.source || '')));
});

test('étape 80 : chiffrage — DVF comparable réel, taxe, hypothèses [H] et enveloppe', () => {
  const rows = [
    { id_mutation: 'M1', date_mutation: '2023-04-06', nature_mutation: 'Vente', valeur_fonciere: 45486, surface_terrain: 44390, surface_reelle_bati: 0, type_local: null },
    { id_mutation: 'M2', date_mutation: '2023-05-15', nature_mutation: 'Vente', valeur_fonciere: 368217.4, surface_terrain: 81473, surface_reelle_bati: 0, type_local: null },
    { id_mutation: 'M3', date_mutation: '2025-02-06', nature_mutation: 'Vente', valeur_fonciere: 533000, surface_terrain: 2100, surface_reelle_bati: 252, type_local: 'Maison' },
  ];
  const muts = mutationsDvf(rows);
  assert.equal(muts.length, 3);
  assert.equal(muts.find((m) => m.id_mutation === 'M1').terrain_seul, true);
  assert.equal(muts.find((m) => m.id_mutation === 'M1').prix_m2_terrain, 1.02);
  const c1 = chiffrerParcelle({ id: 'P1', contenance: 5038, zone: 'UC' }, 4.45, { budgetFoncier: 21000, tauxTfpbCumule: 45.45, tauxTfpnbCumule: 88.11 });
  const c2 = chiffrerParcelle({ id: 'P2', contenance: 4585, zone: 'UC' }, 4.45, { budgetFoncier: 21000, tauxTfpbCumule: 45.45, tauxTfpnbCumule: 88.11 });
  assert.equal(c1.entre_enveloppe, false);
  assert.equal(c2.entre_enveloppe, true);
  assert.equal(c1.viabilisation.marque, '[H]');
  assert.equal(c1.delais.marque, '[H]');
  assert.ok(c1.total.reel_plus_hypotheses > c1.total.part_reelle);
  assert.equal(choisirParcelle([c1, c2]).parcelle, 'P2');
});

test('étape 80 : trois tours en mémoire R2 — le chiffrage réel puis un fait DVF nouveau font basculer le choix', async () => {
  const store = new Map();
  const cache = { get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null), put: async (k, v) => { store.set(k, v); } };
  const cb = {
    ok: true, commune: { code: CODE, nom: 'Commune-Test', dept: '24', lat: 45.0, lon: 1.0 }, date: '2026-12-24', seuil: 3000, parcelles: { total: 10 }, zones: { publie: true }, ppr: { lu: true, features: 0 }, sourcesContraintes: [{ nom: 'Base Mérimée' }, { nom: 'Sites classés' }, { nom: 'Géorisques WFS' }],
    classementAvant: [
      { id: '24999000ZP0001', contenance: 6000, lat: 45.0, lon: 1.0, zone: 'UC', exclue: true, verdict: { statut: 'bloquee', libelle: 'bloquée' }, contraintes: [{ type: 'monument_abords' }] },
      { id: '24999000ZB0108', contenance: 5038, lat: 45.39, lon: 0.38, zone: 'UC', exclue: false, verdict: { statut: 'constructible', libelle: 'constructible' }, contraintes: [] },
      { id: '24999000ZP0133', contenance: 4585, lat: 45.39, lon: 0.38, zone: 'UC', exclue: false, verdict: { statut: 'constructible', libelle: 'constructible' }, contraintes: [] },
    ],
    classement: [
      { id: '24999000ZB0108', contenance: 5038, lat: 45.39, lon: 0.38, zone: 'UC', exclue: false, verdict: { statut: 'constructible', libelle: 'constructible' }, contraintes: [] },
      { id: '24999000ZP0133', contenance: 4585, lat: 45.39, lon: 0.38, zone: 'UC', exclue: false, verdict: { statut: 'constructible', libelle: 'constructible' }, contraintes: [] },
    ],
    changement: null, blocages: [],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('demandes-de-valeurs-foncieres-geolocalisees')) return json({ resources: [{ id: 'r2023', title: 'DVF 2023', format: 'csv.gz' }, { id: 'r2024', title: 'DVF 2024', format: 'csv.gz' }, { id: 'r2025', title: 'DVF 2025', format: 'csv.gz' }] });
    if (u.includes('/resources/r2023/data/')) return json({ data: [
      { id_mutation: 'D23A', date_mutation: '2023-04-06', valeur_fonciere: 45486, surface_terrain: 44390, surface_reelle_bati: 0, type_local: null },
      { id_mutation: 'D23B', date_mutation: '2023-05-15', valeur_fonciere: 368217.4, surface_terrain: 81473, surface_reelle_bati: 0, type_local: null },
      { id_mutation: 'D23C', date_mutation: '2023-07-24', valeur_fonciere: 542500, surface_terrain: 46306, surface_reelle_bati: 0, type_local: null },
    ] });
    if (u.includes('/resources/r2024/data/')) return json({ data: [] });
    if (u.includes('/resources/r2025/data/')) return json({ data: [{ id_mutation: 'D25A', date_mutation: '2025-10-02', valeur_fonciere: 92417.05, surface_terrain: 66192, surface_reelle_bati: 0, type_local: null }] });
    if (u.includes('taxe-fonciere-2026-taux-votes-par-commune')) return json({ resources: [{ format: 'csv', url: 'https://exemple.test/taxe.csv' }] });
    if (u === 'https://exemple.test/taxe.csv') return new Response('code_insee,commune,taux_tfpb_commune_2026_pct,taux_tfpb_commune_et_intercommunalite_2026_pct,taux_tfpnb_commune_et_intercommunalite_2026_pct\n24999,Commune-Test,31.54,45.45,88.11\n', { status: 200 });
    throw new Error(`URL inattendue ${u}`);
  };
  const env = { AI_SESSIONS: cache };
  const p = { dossier, budgetFoncier: 21000, constructibilite: cb };
  const t1 = await repondreInvestissement({ ...p, tour: 1 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t1.ok, true);
  assert.equal(t1.tours.length, 1);
  assert.equal(t1.tours[0].decision.parcelle, '24999000ZB0108');
  assert.ok(store.has('atlas-investissement/dossier/24999.json'));
  const t2 = await repondreInvestissement({ dossier, budgetFoncier: 21000, tour: 2 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t2.ok, true, JSON.stringify(t2.blocages || []));
  assert.equal(t2.tours.length, 2);
  assert.equal(t2.cache, 'R2 (lecture)');
  assert.equal(t2.tours[1].decision.parcelle, '24999000ZP0133');
  assert.equal(t2.tours[1].taxe.taux_tfpnb_cumule_2026_pct, 88.11);
  assert.ok(t2.tours[1].chiffrages[0].viabilisation.marque === '[H]');
  assert.ok(t2.sousRequetes <= 10, `budget ${t2.sousRequetes}`);
  const t3 = await repondreInvestissement({ dossier, budgetFoncier: 21000, tour: 3 }, { env, fetchImpl, requestUrl: 'https://atlas.test/' });
  assert.equal(t3.ok, true, JSON.stringify(t3.blocages || []));
  assert.equal(t3.tours.length, 3);
  assert.equal(t3.tours[2].decision.parcelle, '24999000ZB0108');
  assert.ok(t3.tours[2].changement, 'bascule écrite');
  assert.equal(t3.tours[2].changement.avant, '24999000ZP0133');
  assert.equal(t3.tours[2].changement.apres, '24999000ZB0108');
  assert.match(t3.tours[2].changement.raison, /DVF 2025|D25A|2025-10-02/);
  assert.ok(t3.sousRequetes <= 10, `budget ${t3.sousRequetes}`);
});

test('étape 80 : UI 3 tours, route Worker et module au manifeste', () => {
  const ui = readFileSync('public/atlas/dossier-atelier.js', 'utf8');
  assert.ok(ui.includes('data-adp-invest') && ui.includes('/api/ai/investissement') && ui.includes('adpSecInvestissement'));
  assert.ok(ui.includes('Dérouler les 3 tours') && ui.includes('Bascule'));
  const w = readFileSync('scripts/site-worker.mjs', 'utf8');
  assert.ok(w.includes("sub === '/investissement'") && w.includes('aiInvestissementRoute'));
  const m = JSON.parse(readFileSync('site-deploy.json', 'utf8'));
  assert.ok(m.modules.some((x) => x.name === 'scripts/atlas-investissement.mjs'));
  const src = readFileSync('scripts/atlas-constructibilite.mjs', 'utf8');
  assert.ok(src.includes('verdictDe') && src.includes('contraintes_non_publiees') && src.includes('lirePprWfs'));
  assert.ok(!/24999|24119/.test(src), 'aucune commune codée en dur dans le module');
});

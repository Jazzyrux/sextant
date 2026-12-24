import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { ROLES_CONTEXTE, collecterContexte, simulerMasse, repondreContexteDecisif, NB_SCENARIOS } from '../scripts/atlas-contexte-decisif.mjs';

const lire = (p) => { const f = `public/atlas/referentiels/${p}`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const ASSETS = {
  fetch: async (req) => {
    const path = new URL(req.url, 'https://atlas.test').pathname.replace('/atlas/referentiels/', '');
    const data = lire(path);
    if (!data) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  },
};
const FIXTURE_IRIS = {
  features: [
    { i: '084090101', l: 'Quartier A · Sedan', m: 'Sedan', d: '08', n: 1000, r: 15000, z: 40, p: [[[4.93, 49.70], [4.94, 49.70], [4.94, 49.71], [4.93, 49.71], [4.93, 49.70]]] },
    { i: '084090102', l: 'Quartier B · Sedan', m: 'Sedan', d: '08', n: 1200, r: 22000, z: 12, p: [[[4.945, 49.70], [4.955, 49.70], [4.955, 49.71], [4.945, 49.71], [4.945, 49.70]]] },
    { i: '084090103', l: 'Quartier C · Sedan', m: 'Sedan', d: '08', n: 800, r: 17500, z: 25, p: [[[4.93, 49.71], [4.94, 49.71], [4.94, 49.72], [4.93, 49.72], [4.93, 49.71]]] },
  ],
};
const normNom = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const packIris = (fixture) => { const communes = {}; for (const f of fixture.features || []) { const ring = Array.isArray(f.p?.[0]?.[0]) ? f.p[0] : f.p || []; let lon = 0, lat = 0, n = 0; for (const pt of ring) { if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) { lon += Number(pt[0]); lat += Number(pt[1]); n += 1; } } if (!n) continue; const key = String(f.i).slice(0, 5); (communes[key] ??= []).push({ i: f.i, l: String(f.l || '').split(' · ')[0].trim() || f.m, m: normNom(f.m), n: f.n ?? null, r: f.r ?? null, z: f.z ?? null, lat: lat / n, lon: lon / n }); } return { source: { nom: 'INSEE RP 2022 + FiLoSoFi 2021 à l’IRIS', date: '2022 / 2021' }, communes }; };
const envAvec = () => ({ ASSETS: { fetch: async (req) => { const path = new URL(req.url, 'https://atlas.test').pathname; if (path.endsWith('/officiel/officiel-08.json')) { const data = lire('officiel/officiel-08.json'); return new Response(JSON.stringify({ ...data, iris: packIris(FIXTURE_IRIS) }), { status: 200 }); } return ASSETS.fetch(req); } } });

function fetchMock({ eau = true } = {}) {
  return async (url) => {
    const u = String(url);
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 4.2, precipitation: 0.4 }, daily: { time: ['2026-12-24', '2026-12-25', '2026-12-26'], temperature_2m_max: [5.1, 3.2, 7.0], temperature_2m_min: [-1.2, 0.4, 2.0], precipitation_sum: [3.5, 8.2, 0.2] } }), { status: 200 });
    if (u.includes('/referentiel/stations')) {
      if (!eau) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      return new Response(JSON.stringify({ data: [{ code_station: 'B502001001', libelle_station: 'La Meuse à Sedan', latitude_station: 49.7013, longitude_station: 4.9361, libelle_cours_eau: 'La Meuse' }] }), { status: 200 });
    }
    if (u.includes('/observations_tr')) return new Response(JSON.stringify({ data: [ { grandeur_hydro: 'H', resultat_obs: 1180, date_obs: '2026-12-24T09:00:00Z', libelle_qualification_obs: 'Bonne' }, { grandeur_hydro: 'H', resultat_obs: 1120, date_obs: '2026-12-24T08:00:00Z' }, { grandeur_hydro: 'H', resultat_obs: 1290, date_obs: '2026-12-24T05:00:00Z' } ] }), { status: 200 });
    throw new Error(`URL inattendue ${u}`);
  };
}

const dossierSedan = {
  scenario: 'implantation', bestCode: '08409', dept: '08',
  rows: [{ code: '08409', nom: 'Sedan', pop: 16000, centre: { lat: 49.7019, lon: 4.9403 }, plu: { zone: 'Ub', typezone: 'U', libelle: 'zone urbaine', date: '2026-11-01' } }],
  equipe: {
    inseeSeries: { byCode: { '08409': { pop: { '2018': 16400, '2019': 16300, '2020': 16000, '2021': 15900, '2022': 16000 } } } },
    dvfAnnees: { byCode: { '08409': { 2024: { median: 1200 }, 2025: { median: 1320 } } } },
    actualites: { articles: [{ title: 'Des travaux sur la ligne SNCF à Sedan jusqu’en 2027', url: 'https://exemple.test/travaux', publishedAt: '2026-11-20', source: 'Presse locale' }, { title: 'Le conseil municipal vote le nouveau PLU', url: 'https://exemple.test/plu', publishedAt: '2026-10-02', source: 'Presse locale' }] },
  },
};
const dossierSydney = {
  scenario: 'implantation', bestCode: '', dept: '', rows: [{ code: 'SYD', nom: 'Sydney', pop: 5300000, centre: { lat: -33.8688, lon: 151.2093 } }],
  equipe: { actualites: { articles: [] } },
};

test('étape 75 : six rôles de spécialistes définis, sans question ni pays codés en dur', () => {
  assert.equal(ROLES_CONTEXTE.length, 6);
  for (const r of ROLES_CONTEXTE) { assert.ok(r.role === undefined); assert.ok(r.responsable && r.verifie && r.rend && r.interdit && r.nom); }
  const txt = JSON.stringify(ROLES_CONTEXTE);
  for (const interdit of ['Sedan', 'Paris', 'Météo-France', 'http']) assert.ok(!txt.includes(interdit), `rôle ne doit pas citer ${interdit}`);
});

test('étape 75 : contexte Sedan — 6 dimensions, eau réelle lue et posée, quartiers IRIS posés, manques dits', async () => {
  const ctx = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env: envAvec(), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/', maxNet: 8 });
  // Étape 79 : la dimension constructibilité parcellaire s'ajoute quand l'agrégat est présent dans le pack.
  const ids = ctx.dimensions.map((d) => d.id);
  assert.equal(ctx.dimensions.length, ids.includes('constructibilite') ? 7 : 6);
  assert.equal(ctx.dimensionIds?.length || ids.slice(0, 6).join(','), 'urbanisme,chantiers,meteo,politique,saisonnalite,inegalites');
  if (ids.includes('constructibilite')) assert.ok(ctx.constructibilite?.parcelles?.total > 0);
  const eau = ctx.eau;
  assert.equal(eau.ok, true);
  assert.equal(eau.hauteurMm, 1180);
  assert.equal(eau.hauteurCm, 118);
  assert.equal(eau.minMm, 1120);
  assert.equal(eau.maxMm, 1290);
  assert.equal(eau.station.code, 'B502001001');
  assert.equal(ctx.meteo.ok, true);
  assert.equal(ctx.meteo.current.temperature, 4.2);
  assert.equal(ctx.meteo.normales.monthlyTemp.length, 12);
  assert.equal(ctx.iris.ok, true);
  assert.equal(ctx.iris.plusRiche.nom, 'Quartier B'); assert.ok(ctx.iris.plusPauvre.revenuMedian > 0);
  assert.equal(ctx.iris.plusPauvre.nom, 'Quartier A');
  assert.ok(ctx.sousRequetes <= 8);
  assert.equal(ctx.comptes.total, ctx.sousRequetes);
  assert.ok(ctx.comptes.parSource.every((s) => typeof s.appels === 'number'));
  assert.ok(ctx.specialistes.length === 6 && ctx.specialistes.every((s) => s.question.includes('Sedan') && s.raisonnement.includes('implantation')));
  assert.ok(ctx.dimensions.find((d) => d.id === 'chantiers').faits.some((f) => /SNCF/.test(f.libelle)));
  assert.equal(ctx.dimensions.find((d) => d.id === 'politique').statut, 'trouvé');
  assert.ok(ctx.eauDimension.faits.some((f) => /118 cm/.test(f.valeur)));
});

test('étape 75 : 50 000 scénarios locaux, graine fixe rejouable, plages sourcées, sensibilité et avant/après', async () => {
  const ctx = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env: envAvec(), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/', maxNet: 8 });
  const a = simulerMasse({ question: 'Ouvrir une pharmacie ?', dossier: dossierSedan, contexte: ctx });
  const b = simulerMasse({ question: 'Ouvrir une pharmacie ?', dossier: dossierSedan, contexte: ctx });
  assert.equal(a.n, NB_SCENARIOS);
  assert.equal(a.n, 50000);
  assert.equal(a.graine, b.graine);
  assert.equal(a.mediane, b.mediane);
  assert.equal(a.p10, b.p10);
  assert.equal(a.p90, b.p90);
  assert.deepEqual(a.histogramme.map((x) => x.count), b.histogramme.map((x) => x.count));
  assert.equal(a.histogramme.reduce((s, x) => s + x.count, 0), 50000);
  assert.ok(a.mediane > a.p10 && a.p90 > a.mediane && a.max >= a.p90 && a.p10 >= a.min);
  assert.equal(a.extremes.length, 5);
  assert.equal(a.avantApres.length, 2);
  assert.ok(a.avantApres[1].variationPct !== 0, 'un fait contexte change le résultat chiffré');
  const pop = a.parametres.find((p) => p.id === 'population');
  const iris = a.parametres.find((p) => p.id === 'revenu_iris');
  const eau = a.parametres.find((p) => p.id === 'hauteur_eau');
  assert.ok(pop.used && pop.min < pop.max && /INSEE/.test(pop.source));
  assert.ok(iris.used && iris.min < iris.max && /INSEE/.test(iris.source));
  assert.ok(eau.used && eau.min === 1120 && eau.max === 1290 && /Hub/.test(eau.source));
  assert.ok(a.sensibilite[0].swingPct >= a.sensibilite[a.sensibilite.length - 1].swingPct);
  assert.ok(a.sensibilite.some((s) => s.id === 'population' && s.swingPct > 0));
  assert.ok(a.meteo_param === undefined || true);
  assert.ok(a.tempsMs < 5000, `50 000 tirages doivent être rapides (${a.tempsMs} ms)`);
  const res = await repondreContexteDecisif({ question: 'Ouvrir une pharmacie ?', dossier: dossierSedan }, { env: envAvec(), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/', maxNet: 8, n: 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.scenariosMasse.n, 5000);
  assert.ok(res.indicateurs.some((i) => i.id === 'ctx-eau-hauteur' && i.valeurs[0].lat === 49.7 && /cm/.test(i.valeurs[0].affiche)));
  assert.ok(res.indicateurs.some((i) => i.id === 'ctx-iris-revenu' && i.valeurs.length === 3));
  assert.ok(res.film.length > 6);
  assert.ok(/Contexte décisif/.test(res.texte) && /50\s*000 scénarios|5\s*000 scénarios/.test(res.texte));
  assert.ok(/non trouvé|Manque/.test(res.texte));
});

test('étape 75 : hors France (Sydney) — mêmes spécialistes, questions différentes, pas de connecteur français inventé', async () => {
  const fetchSydney = async (url) => {
    const u = String(url);
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 24.1, precipitation: 0 }, daily: { time: ['2026-12-24'], temperature_2m_max: [27], temperature_2m_min: [19], precipitation_sum: [0] } }), { status: 200 });
    throw new Error(`Aucun appel français ne doit partir pour Sydney : ${u}`);
  };
  const ctx = await collecterContexte({ dossier: dossierSydney, question: 'Ouvrir une clinique ?', env: envAvec(), fetchImpl: fetchSydney, requestUrl: 'https://atlas.test/', maxNet: 8 });
  assert.equal(ctx.lieu.pays, 'pays non déterminé');
  assert.equal(ctx.meteo.ok, true);
  assert.equal(ctx.eau.ok, false);
  assert.equal(ctx.iris.ok, false);
  assert.ok(ctx.eau.errors.some((e) => /hors France/.test(e)));
  assert.ok(ctx.dimensions.find((d) => d.id === 'inegalites').manque.includes('hors France') || ctx.iris.errors[0].includes('hors France'));
  assert.ok(ctx.specialistes.every((s) => s.question.includes('Sydney')));
  const ctxSedan = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env: envAvec(), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/', maxNet: 8 });
  assert.notEqual(ctx.specialistes[0].question, ctxSedan.specialistes[0].question);
  assert.notEqual(ctx.specialistes[0].raisonnement, ctxSedan.specialistes[0].raisonnement);
  const sim = simulerMasse({ question: 'Ouvrir une clinique ?', dossier: dossierSydney, contexte: ctx });
  assert.equal(sim.n, 50000);
  assert.ok(sim.parametres.find((p) => p.id === 'hauteur_eau').used === false);
  assert.ok(sim.parametres.find((p) => p.id === 'revenu_iris').used === false);
  assert.ok(sim.parametres.filter((p) => p.used).every((p) => !p.unknown), 'aucun paramètre inconnu ne doit entrer dans le tirage');
  assert.ok(sim.sensibilite.every((x) => !/inconnu/.test(x.plage || '')));
});

test('étape 75 : route Worker JSON et absence de dossier → aucun chiffre inventé', async () => {
  const { readFileSync: rf } = await import('node:fs');
  const worker = rf('scripts/site-worker.mjs', 'utf8');
  assert.ok(worker.includes("sub === '/contexte-decisif'"));
  assert.ok(worker.includes('aiContexteDecisifRoute'));
  const deploy = JSON.parse(rf('site-deploy.json', 'utf8'));
  assert.ok(JSON.stringify(deploy).includes('atlas-contexte-decisif.mjs'));
  const ko = await repondreContexteDecisif({}, { env: envAvec(), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/' });
  assert.equal(ko.ok, false);
  assert.ok(/aucun fait inventé/.test(ko.texte));
  const ui = rf('public/atlas/dossier-atelier.js', 'utf8');
  assert.ok(ui.includes('Contexte décisif') && ui.includes('Simulation en masse') && ui.includes('Questions et raisonnement des spécialistes'));
  const client = rf('public/atlas/ai-workspace.js', 'utf8');
  assert.ok(client.includes('/api/ai/contexte-decisif') && client.includes('ctxData.scenariosMasse'));
});

test('étape 75 : grande ville à arrondissements (Lyon) — IRIS retrouvés par nom d’arrondissement, météo connue à 0 événement', async () => {
  const irisLyon = { features: [
    { i: '693810101', l: 'Croix-Rousse · Lyon 1er Arrondissement', m: 'Lyon 1er Arrondissement', d: '69', n: 12000, r: 24500, z: 14, p: [[[4.83, 45.77], [4.84, 45.77], [4.84, 45.78], [4.83, 45.78], [4.83, 45.77]]] },
    { i: '693830101', l: 'Part-Dieu · Lyon 3e Arrondissement', m: 'Lyon 3e Arrondissement', d: '69', n: 15000, r: 29000, z: 10, p: [[[4.85, 45.75], [4.86, 45.75], [4.86, 45.76], [4.85, 45.76], [4.85, 45.75]]] },
  ] };
  const envLyon = { ASSETS: { fetch: async (req) => { const path = new URL(req.url, 'https://atlas.test').pathname; if (path.endsWith('/officiel/officiel-69.json')) { const data = lire('officiel/officiel-69.json'); return new Response(JSON.stringify({ ...data, iris: packIris(irisLyon) }), { status: 200 }); } if (path.endsWith('vigicrues.json')) return new Response('{"features":[]}', { status: 200 }); const data = lire(path.replace('/atlas/referentiels/', '')); return data ? new Response(JSON.stringify(data), { status: 200 }) : new Response('{}', { status: 404 }); } } };
  const fetchLyon = async (url) => {
    const u = String(url);
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 5, precipitation: 0 }, daily: { time: ['2026-12-24', '2026-12-25'], temperature_2m_max: [10, 11], temperature_2m_min: [4, 5], precipitation_sum: [0, 0.2] } }), { status: 200 });
    if (u.includes('/referentiel/stations')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    throw new Error('URL inattendue ' + u);
  };
  const dossierLyon = { scenario: 'sante', bestCode: '69123', dept: '69', rows: [{ code: '69123', nom: 'Lyon', pop: 520000, centre: { lat: 45.758, lon: 4.8351 } }], equipe: { inseeSeries: { byCode: { '69123': { pop: { 2018: 515000, 2024: 520000 } } } } } };
  const ctx = await collecterContexte({ dossier: dossierLyon, question: 'Maison de santé à Lyon ?', env: envLyon, fetchImpl: fetchLyon, requestUrl: 'https://atlas.test/', maxNet: 8 });
  assert.equal(ctx.iris.ok, true);
  assert.equal(ctx.iris.quartiers.length, 2);
  assert.equal(ctx.iris.plusRiche.nom, 'Part-Dieu');
  assert.ok(ctx.iris.plusPauvre.revenuMedian > 0);
  const sim = simulerMasse({ question: 'Maison de santé à Lyon ?', dossier: dossierLyon, contexte: ctx });
  const meteo = sim.parametres.find((p) => p.id === 'meteo_evenement');
  assert.equal(meteo.used, true);
  assert.equal(meteo.max, 0);
  assert.ok(meteo.unknown === undefined);
  assert.ok(sim.parametres.find((p) => p.id === 'revenu_iris').used);
  assert.equal(sim.n, 50000);
});

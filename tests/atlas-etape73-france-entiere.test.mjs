import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';
import { executerEquipeAgents, rechercherActualites, chargerZonageArs, chargerSeriesInsee } from '../scripts/atlas-equipe-agents.mjs';

const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
const assetEnv = () => ({
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${decodeURIComponent(url.pathname)}`, import.meta.url);
      try { return new Response(await readFile(path), { status: 200, headers: { 'content-type': 'application/json' } }); }
      catch { return new Response('{}', { status: 404 }); }
    },
  },
});

const RSS_SEDAN = `<?xml version="1.0"?><rss><channel>
<item><title>Sedan : un chantier structurant lancé rue de la Victoire</title><link>https://exemple.test/actus/sedan-chantier</link><pubDate>Tue, 23 Dec 2026 09:00:00 GMT</pubDate><source>Presse Locale</source></item>
</channel></rss>`;
const RSS_ARDE = `<?xml version="1.0"?><rss><channel>
<item><title>Ardennes : le département lance son plan de redynamisation</title><link>https://exemple.test/actus/ardennes-plan</link><pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate><source>Presse Départementale</source></item>
</channel></rss>`;

const dossierLieux = (codes, noms, scenario = 'logistique') => {
  const rows = noms.map((nom, i) => ({ code: codes[i], nom, pop: 1500 + i * 1000, centre: { lon: 4.9 + i * 0.01, lat: 49.7 + i * 0.01 }, concurrents: 2, total: 2 }));
  return { scenario, dept: '08', deptLabel: 'Ardennes (08)', consult: '2026-12-24', bestCode: codes[0], rows, sourceConcurrents: 'test' };
};
const relancePrecedent = { actualites: { ok: true, query: 'Sedan Ardennes', source: 'test', readAt: '2026-12-24T08:00:00.000Z', articles: [{ title: 'Sedan : chantier', url: 'https://exemple.test/a', publishedAt: '2026-12-23T09:00:00.000Z' }] } };

test('étape 73 — santé hors Île-de-France et en Outre-mer : Saint-Denis (974), RPPS 362 généralistes et zonage ARS NC publié', async () => {
  const env = assetEnv();
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'La Réunion', code: '974' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=974')) return Response.json([
      { nom: 'Saint-Denis', code: '97411', population: 153810, centre: point(55.4481, -20.8821), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Je cherche une maison de santé autour de Saint-Denis (974).', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'sante');
  const row = out.dossier.rows[0];
  assert.equal(row.code, '97411');
  assert.equal(row.generalistes, 362);
  assert.ok(row.densite > 200 && row.densite < 260, `densité calculée pour Saint-Denis (${row.densite})`);
  assert.equal(row.zonageArs?.niveau, 'NC');
  assert.match(out.texte, /non communiqué \(NC\)/);
  assert.match(out.texte, /Zonage ARS médecins \(donnée ouverte, arrêtés régionaux\)/);
  assert.match(out.texte, /DataSanté|Atlasanté/);
});

test('étape 73 — zonage ARS : 104 agrégats par département issus du jeu ouvert, Sedan ZIP et Saint-Denis NC, aucun seuil inventé', async () => {
  const reader = { async assetJson(path) { return JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), 'utf8')); } };
  const dir = new URL('../public/atlas/referentiels/zonage-ars/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => /^medecins-[0-9A-Z]+\.json$/.test(f));
  assert.ok(files.length >= 100, `agrégats par département présents (${files.length})`);
  const ardennes = await chargerZonageArs(reader, '08', ['08409', '08043']);
  assert.equal(ardennes.byCode['08409'].niveau, '1_ZIP');
  assert.equal(ardennes.byCode['08409'].dateArrete, '18/12/2025');
  assert.match(ardennes.meta.source, /DataSanté|Atlasanté/);
  assert.match(ardennes.meta.licence, /Licence Ouverte 2.0/);
  assert.equal(ardennes.meta.dateMaj, '14/12/2026');
  const reunion = await chargerZonageArs(reader, '974', ['97411']);
  assert.equal(reunion.byCode['97411'].niveau, 'NC');
  assert.equal(reunion.byCode['97411'].dateArrete, '17/12/2025');
  const build = await readFile(new URL('../scripts/atlas-zonage-ars-build.mjs', import.meta.url), 'utf8');
  assert.match(build, /zonages-des-professionnels-de-sante-liberaux/);
  assert.match(build, /t-zonages-com\.csv/);
});

test('étape 73/74 — Outre-mer : séries population 2017-2024 de Saint-Denis (974) et revenu FiLoSoFi 2021 branché, aucun chiffre inventé', async () => {
  const reader = { async assetJson(path) { return JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), 'utf8')); } };
  const out = await chargerSeriesInsee(reader, '974', ['97411', '99999']);
  const pop = out.byCode['97411']?.pop;
  assert.ok(pop && Object.keys(pop).length === 8, 'population 2017-2024');
  assert.ok(pop['2017'] > 100000 && pop['2024'] > 100000);
  const rev = out.byCode['97411']?.rev;
  assert.ok(rev && Object.keys(rev).length === 5, 'revenu médian FiLoSoFi 2017-2021 branché pour La Réunion');
  assert.ok(rev['2021'] > 15000 && rev['2021'] < 25000);
  assert.equal(out.byCode['99999'], undefined);
});

test('étape 73 — RPPS et indicateurs santé hors dossier santé : le tour 2 allume l’agent, RPPS et zonage ARS sont lus pour Sedan et Balan', async () => {
  const env = assetEnv();
  const fetchImpl = async () => new Response('indisponible', { status: 503 });
  const callModel = async ({ system }) => {
    if (/TOUR 1/i.test(String(system)) || /questions/i.test(String(system))) {
      return { ok: true, text: JSON.stringify({ agents: {} }), model: 'test', provider: 'test' };
    }
    return { ok: true, text: JSON.stringify({ confrontations: {}, questions: {}, activer: ['sante'] }), model: 'test', provider: 'test' };
  };
  const out = await executerEquipeAgents({
    question: 'Et avec 3 concurrents max ?', scenario: 'logistique', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08409', '08043'], ['Sedan', 'Balan']), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel,
    precedent: relancePrecedent, relance: true, maxNet: 60,
  });
  assert.ok(out.equipe.actifs.includes('sante'), 'agent santé allumé par le tour 2 sans scénario santé');
  const sante = out.equipe.agents.find((a) => a.id === 'sante');
  assert.ok(sante?.mesures.some((m) => /Généralistes RPPS — Sedan/.test(m.libelle)), 'mesure RPPS produite');
  assert.ok(sante?.mesures.some((m) => /Zonage ARS médecins — Sedan/.test(m.libelle)), 'mesure zonage ARS produite');
  assert.equal(out.equipe.rpps?.communes?.['08409'], 19);
  assert.equal(out.equipe.zonageArs?.byCode?.['08409']?.niveau, '1_ZIP');
  assert.equal(out.equipe.zonageArs?.byCode?.['08043']?.niveau, '1_ZIP');
  assert.match(out.texte, /Généralistes RPPS/);
  assert.match(out.texte, /Zonage ARS médecins/);
  assert.match(out.texte, /ZIP — zone d’intervention prioritaire/);
});

test('étape 73 — matrice OSRM au-delà de 8 communes : 10 communes, 2 appels table découpés, chaque appel chronométré', async () => {
  const env = assetEnv();
  const vus = { table: [] };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('/table/v1/')) {
      const coordsPart = u.split('/table/v1/')[1].split('?')[0].split('/').slice(1).join('/');
      const n = coordsPart.split(';').length;
      vus.table.push(n);
      const m = Array.from({ length: n }, () => Array.from({ length: n }, () => 600));
      const d = Array.from({ length: n }, () => Array.from({ length: n }, () => 6000));
      return Response.json({ code: 'Ok', durations: m, distances: d });
    }
    if (u.includes('news.google.com')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    return new Response('indisponible', { status: 503 });
  };
  const codes = Array.from({ length: 10 }, (_, i) => String(8000 + i));
  const noms = ['Sedan', 'Balan', 'Bazeilles', 'Donchery', 'Givonne', 'Floing', 'Glaire', 'Illy', 'Vivier-au-Court', 'Vrigne-aux-Bois'];
  const out = await executerEquipeAgents({
    question: 'Compare ces 10 communes de l’Ardenne.', scenario: 'logistique', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(codes, noms), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null,
    maxNet: 60,
  });
  assert.deepEqual(vus.table, [9, 2], 'origine + 8 destinations, puis origine + 1 destination');
  const appels = out.equipe.acces?.appels || [];
  assert.equal(appels.length, 2);
  assert.equal(appels[0].lot, 1);
  assert.equal(appels[0].destinations.length, 8);
  assert.equal(appels[1].lot, 2);
  assert.equal(appels[1].destinations.length, 1);
  for (const a of appels) {
    assert.equal(a.ok, true);
    assert.ok(a.sousRequetes >= 1, `appel ${a.lot} : sous-requête comptée`);
    assert.ok(Number.isFinite(a.wallMs) && a.wallMs >= 0, `appel ${a.lot} : temps mesuré`);
    assert.ok(a.ms === null || Number.isFinite(a.ms), `appel ${a.lot} : latence OSRM`);
  }
  const terrain = out.equipe.agents.find((a) => a.id === 'terrain');
  assert.ok(terrain.mesures.some((m) => /Matrice OSRM découpée — 2 appel\(s\)/.test(m.libelle)));
  assert.match(out.texte, /Matrice OSRM découpée\*\* \(origine \+ 8 destinations maximum par appel, aucun plafond à 8 communes\)/);
  assert.match(out.texte, /appel 1 — 8 destination\(s\)/);
  assert.match(out.texte, /appel 2 — 1 destination\(s\)/);
  assert.ok(!(out.equipe.acces?.nonMesures || []).length, 'aucune commune non mesurée quand le budget suffit');
  assert.equal(out.ecran?.acces?.appels?.length, 2);
  const src = await readFile(new URL('../scripts/atlas-equipe-agents.mjs', import.meta.url), 'utf8');
  assert.match(src, /for \(let i = 0; i < dests\.length; i \+= 8\)/);
  assert.doesNotMatch(src, /lieux\.length\s*<=\s*8/);
});

test('étape 73 — actualité : 429 montré, repli Bing, puis cache R2 lieu/jour au 2e appel sans aucun réseau', async () => {
  const store = new Map();
  const bucket = () => ({
    get: async (key) => (store.has(key) ? { text: async () => store.get(key) } : null),
    put: async (key, value) => { store.set(key, value); },
  });
  const urls1 = [];
  const reader1 = {
    env: { AI_SESSIONS: bucket() }, canUse: () => true,
    async urlFetch(url) {
      urls1.push(String(url));
      if (String(url).includes('news.google.com')) throw new Error('GET news.google.com : HTTP 429');
      if (String(url).includes('bing.com')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      throw new Error(`source inattendue : ${url}`);
    },
  };
  const first = await rechercherActualites(reader1, 'Sedan Ardennes', null, { dept: '08', commune: 'Sedan' });
  assert.equal(first.ok, true);
  assert.match(first.source, /Bing News RSS/);
  assert.equal(first.tried[0].code, 'HTTP_429');
  assert.equal(first.tried[1].ok, true);
  const keys = [...store.keys()].filter((k) => k.startsWith('atlas-news/'));
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^atlas-news\/\d{4}-\d{2}-\d{2}\/08\/sedan\/[0-9a-f]{8}\.json$/);
  let reseau2 = 0;
  const reader2 = {
    env: { AI_SESSIONS: bucket() }, canUse: () => true,
    async urlFetch() { reseau2 += 1; throw new Error('le cache doit éviter le réseau'); },
  };
  const second = await rechercherActualites(reader2, 'Sedan Ardennes', null, { dept: '08', commune: 'Sedan' });
  assert.equal(reseau2, 0, 'aucun appel réseau au 2e tour');
  assert.equal(second.ok, true);
  assert.equal(second.cache?.hit, true);
  assert.match(second.cache.lecture, /aucun appel réseau/);
  assert.equal(second.articles[0].url, 'https://exemple.test/actus/sedan-chantier');
  assert.match(second.articles[0].publishedAt, /^2026-12-23T09:00:00/);
});

test('étape 73/74 — disjoncteur Google News : après HTTP 429, la source n’est plus rappelée et Bing prend le relais', async () => {
  const stamps = [];
  let bing = 0;
  const reader = {
    env: {}, canUse: () => true,
    async urlFetch(url) {
      if (String(url).includes('news.google.com')) {
        stamps.push(Date.now());
        throw new Error('GET news.google.com : HTTP 429');
      }
      bing += 1;
      return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    },
  };
  const un = await rechercherActualites(reader, 'Sedan requête une', null, { dept: '08', commune: 'Sedan' });
  const deux = await rechercherActualites(reader, 'Sedan requête deux', null, { dept: '08', commune: 'Sedan' });
  assert.equal(stamps.length, 1, 'Google News appelé une seule fois avant coupure du disjoncteur');
  assert.equal(bing, 2, 'Bing sert de repli pour les deux requêtes');
  assert.equal(un.source, 'Bing News RSS');
  assert.equal(deux.source, 'Bing News RSS');
  assert.match(deux.tried.find((t) => t.source === 'Google News RSS').reason, /non rappelée/);
});

test('étape 73/74 — commune sans presse propre : la recherche descend au canton (COG 2026) et le dit', async () => {
  const env = assetEnv();
  const urls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('news.google.com')) {
      const q = new URL(u).searchParams.get('q') || '';
      return new Response(/Balan/.test(q) ? RSS_SEDAN : RSS_ARDE, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    }
    return new Response('indisponible', { status: 503 });
  };
  const out = await executerEquipeAgents({
    question: 'Et avec 3 concurrents max ?', scenario: 'logistique', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08043', '08409'], ['Balan', 'Sedan']), env, requestUrl: 'https://atlas.internal/', fetchImpl,
    callModel: null, maxNet: 60,
  });
  const act = out.equipe.actualites;
  assert.equal(act.niveau, 'canton');
  assert.equal(act.requeteCommune, 'Balan Ardennes');
  assert.equal(act.requeteDepartement, 'Ardennes actualité locale');
  assert.match(act.descendu, /Aucune presse propre à Balan/);
  assert.match(act.descendu, /Descente sur le découpage INSEE COG 2026/);
  assert.match(act.descendu, /canton « Sedan-3 Ardennes actualité locale » : article trouvé/);
  assert.match(act.descendu, /Trouvé au niveau canton \(Sedan-3\)/);
  assert.equal(act.essaiCommune.articles, 1);
  assert.equal(act.query, 'Sedan-3 Ardennes actualité locale');
  assert.equal(act.articles[0].url, 'https://exemple.test/actus/ardennes-plan');
  assert.ok(act.niveaux.some((n) => n.niveau === 'commune' && n.statut === 'aucun article ne cite la commune'));
  assert.ok(act.niveaux.some((n) => n.niveau === 'canton' && n.statut === 'article trouvé' && n.code === '0816'));
  assert.ok(urls.some((u) => /news\.google\.com/.test(u) && decodeURIComponent(u).includes('q=Balan Ardennes')));
  assert.ok(urls.some((u) => /news\.google\.com/.test(u) && decodeURIComponent(u).includes('q=Sedan-3 Ardennes actualité locale')));
  assert.match(out.texte, /Recherche « Sedan-3 Ardennes actualité locale »/);
  assert.match(out.texte, /descente : niveau canton/);
  assert.match(out.texte, /Aucune presse propre à Balan/);
  assert.equal(out.ecran.actualites.niveau, 'canton');
  assert.match(out.ecran.actualites.descendu, /canton/);
});

test('étape 73 — isochrone hors Loiret : axe A34 lu sur Overpass autour de Sedan, OSRM table et Valhalla public', async () => {
  const env = assetEnv();
  const vus = { overpass: 0, osrmTable: 0, valhalla: 0, requete: '' };
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Ardennes', code: '08' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=08')) return Response.json([
      { nom: 'Sedan', code: '08409', population: 16667, centre: point(4.9427, 49.7019), contour: null },
      { nom: 'Balan', code: '08043', population: 1579, centre: point(4.9401, 49.6881), contour: null },
      { nom: 'Bazeilles', code: '08053', population: 2500, centre: point(4.9761, 49.6789), contour: null },
      { nom: 'Donchery', code: '08142', population: 2400, centre: point(4.8722, 49.6967), contour: null },
    ]);
    if (u.includes('overpass')) {
      vus.overpass += 1;
      vus.requete = decodeURIComponent(String(options.body || ''));
      return Response.json({ elements: [{ tags: { ref: 'A 34', highway: 'motorway' }, geometry: [
        { lon: 4.85, lat: 49.68 }, { lon: 4.93, lat: 49.70 }, { lon: 4.99, lat: 49.73 }, { lon: 5.05, lat: 49.75 },
      ] }] });
    }
    if (u.includes('/table/v1/')) {
      vus.osrmTable += 1;
      const q = new URL(u);
      const destinations = q.searchParams.get('destinations').split(';').length;
      const sources = q.searchParams.get('sources').split(';').length;
      const durations = Array.from({ length: sources }, () => Array.from({ length: destinations }, () => 1200));
      const distances = durations.map((row) => row.map((s) => s * 12));
      return Response.json({ code: 'Ok', durations, distances });
    }
    if (u.includes('valhalla1.openstreetmap.de/isochrone')) {
      vus.valhalla += 1;
      return Response.json({ features: [{ geometry: { type: 'Polygon', coordinates: [[[4.4, 49.3], [5.6, 49.3], [5.6, 50.1], [4.4, 50.1], [4.4, 49.3]]] } }] });
    }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un entrepôt logistique autour de Sedan (08), à moins de 30 min de l'A34.", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'logistique');
  assert.equal(out.dossier.criteres.refAutoroute, 'A34');
  assert.equal(out.dossier.criteres.maxAccessMin, 30);
  assert.ok(vus.overpass >= 1, 'axe lu sur Overpass');
  assert.match(vus.requete, /A\[ \]\*34/, 'requête Overpass générique sur la référence A34');
  assert.ok(!/Loiret/.test(vus.requete), 'aucune référence au Loiret');
  assert.ok(vus.osrmTable >= 1, 'matrice OSRM table de l’axe et de l’équipe');
  assert.equal(vus.valhalla, out.dossier.rows.length, 'une isochrone Valhalla par chef-lieu');
  for (const r of out.dossier.rows) {
    assert.ok(r.accessMin != null, `${r.nom} : temps OSRM mesuré`);
    assert.equal(r.accessIso, true, `${r.nom} : dans l’isochrone`);
  }
  assert.match(out.texte, /Accès à A34 \(isochrone routière réelle, 30 min\)/);
  assert.match(out.texte, /Axe A34 lu sur OSM via Overpass/);
  assert.match(out.texte, /Valhalla public FOSSGIS/);
  assert.doesNotMatch(out.texte, /Accès à A34\*\* : non mesuré/);
});

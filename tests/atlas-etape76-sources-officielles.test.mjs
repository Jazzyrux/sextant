import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { collecterContexte, simulerMasse, repondreContexteDecisif, indicateursContexte, NB_SCENARIOS } from '../scripts/atlas-contexte-decisif.mjs';

const lire = (p) => { const f = `public/atlas/referentiels/${p}`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const FIXTURE_IRIS_08 = { features: [
  { i: '084090101', l: 'Quartier A · Sedan', m: 'Sedan', d: '08', n: 1000, r: 15000, z: 40, p: [[[4.93, 49.70], [4.94, 49.70], [4.94, 49.71], [4.93, 49.71], [4.93, 49.70]]] },
  { i: '084090102', l: 'Quartier B · Sedan', m: 'Sedan', d: '08', n: 1200, r: 22000, z: 12, p: [[[4.945, 49.70], [4.955, 49.70], [4.955, 49.71], [4.945, 49.71], [4.945, 49.70]]] },
  { i: '084090103', l: 'Quartier C · Sedan', m: 'Sedan', d: '08', n: 800, r: 17500, z: 25, p: [[[4.93, 49.71], [4.94, 49.71], [4.94, 49.72], [4.93, 49.72], [4.93, 49.71]]] },
] };
const FIXTURE_IRIS_69 = { features: [
  { i: '693810101', l: 'Croix-Rousse · Lyon 1er Arrondissement', m: 'Lyon 1er Arrondissement', d: '69', n: 12000, r: 24500, z: 14, p: [[[4.83, 45.77], [4.84, 45.77], [4.84, 45.78], [4.83, 45.78], [4.83, 45.77]]] },
  { i: '693830101', l: 'Part-Dieu · Lyon 3e Arrondissement', m: 'Lyon 3e Arrondissement', d: '69', n: 15000, r: 29000, z: 10, p: [[[4.85, 45.75], [4.86, 45.75], [4.86, 45.76], [4.85, 45.76], [4.85, 45.75]]] },
] };
const normNom = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const packIris = (fixture) => { const communes = {}; for (const f of fixture.features || []) { const ring = Array.isArray(f.p?.[0]?.[0]) ? f.p[0] : f.p || []; let lon = 0, lat = 0, n = 0; for (const pt of ring) { if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) { lon += Number(pt[0]); lat += Number(pt[1]); n += 1; } } if (!n) continue; const key = String(f.i).slice(0, 5); (communes[key] ??= []).push({ i: f.i, l: String(f.l || '').split(' · ')[0].trim() || f.m, m: normNom(f.m), n: f.n ?? null, r: f.r ?? null, z: f.z ?? null, lat: lat / n, lon: lon / n }); } return { source: { nom: 'INSEE RP 2022 + FiLoSoFi 2021 à l’IRIS', date: '2022 / 2021' }, communes }; };
const envAvec = (fixtures = {}) => ({ ASSETS: { fetch: async (req) => {
  const path = new URL(req.url, 'https://atlas.test').pathname;
  if (fixtures[path]) return new Response(JSON.stringify(fixtures[path]), { status: 200 });
  // Étape 77 : les IRIS sont désormais précalculés dans officiel-XX.json ; les fixtures de test les remplacent par département.
  const mOff = path.match(/\/officiel\/officiel-([^/]+)\.json$/);
  if (mOff) {
    const data = lire(`officiel/officiel-${mOff[1]}.json`);
    let pack = data?.iris;
    for (const [k, v] of Object.entries(fixtures)) if (/\/iris\/iris-/.test(k) && v?.features?.[0]?.d && String(v.features[0].d).toUpperCase() === String(mOff[1]).toUpperCase()) pack = packIris(v);
    return data ? new Response(JSON.stringify({ ...data, iris: pack }), { status: 200 }) : new Response('{}', { status: 404 });
  }
  const data = lire(path.replace('/atlas/referentiels/', ''));
  return data ? new Response(JSON.stringify(data), { status: 200 }) : new Response('{}', { status: 404 });
} } });

const SIRI_XML = `<?xml version="1.0"?><Siri><PtSituationElement><SituationNumber>1</SituationNumber><StartTime>2026-12-24T06:00:00+01:00</StartTime><EndTime>2026-12-24T20:00:00+01:00</EndTime><Severity>major</Severity><Summary xml:lang="FR">Travaux en gare de Sedan</Summary><Description xml:lang="FR">Interruption des circulations en gare de Sedan ce jour.</Description></PtSituationElement><PtSituationElement><SituationNumber>2</SituationNumber><ValidityPeriod><StartTime>2026-12-24T00:00:00+01:00</StartTime><EndTime>2026-12-25T00:00:00+01:00</EndTime></ValidityPeriod><Severity>slight</Severity><Summary xml:lang="FR">Affluence</Summary><Description xml:lang="FR">Une affluence importante est signalée.</Description></PtSituationElement></Siri>`;

function fetchFrance({ lat = 49.7019, lon = 4.9403 } = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 4.2, precipitation: 0.4 }, daily: { time: ['2026-12-24', '2026-12-25', '2026-12-26'], temperature_2m_max: [5.1, 3.2, 7.0], temperature_2m_min: [-1.2, 0.4, 2.0], precipitation_sum: [3.5, 8.2, 0.2] } }), { status: 200 });
    if (u.includes('/referentiel/stations')) return new Response(JSON.stringify({ data: [{ code_station: lat > 48 ? 'B502001001' : 'U471001003', libelle_station: lat > 48 ? 'La Meuse à Sedan' : 'La Saône à Lyon', latitude_station: lat, longitude_station: lon, libelle_cours_eau: lat > 48 ? 'La Meuse' : 'La Saône' }] }), { status: 200 });
    if (u.includes('/observations_tr')) return new Response(JSON.stringify({ data: [{ grandeur_hydro: 'H', resultat_obs: 1180, date_obs: '2026-12-24T09:00:00Z', libelle_qualification_obs: 'Bonne' }, { grandeur_hydro: 'H', resultat_obs: 1120, date_obs: '2026-12-24T08:00:00Z' }, { grandeur_hydro: 'H', resultat_obs: 1290, date_obs: '2026-12-24T05:00:00Z' }] }), { status: 200 });
    if (u.includes('/stationhydro/') && u.includes('/seuils')) return new Response(`<html><div data-threshold-values="[{&quot;key&quot;:0,&quot;value&quot;:5570,&quot;stationCode&quot;:&quot;B502001001&quot;,&quot;tolerance&quot;:0,&quot;activationDate&quot;:&quot;2014-06-18T09:48:14Z&quot;,&quot;deactivationDate&quot;:null}]"></div></html>`, { status: 200, headers: { 'Content-Type': 'text/html' } });
    if (u.includes('overpass-api.de') && method === 'POST') return new Response(JSON.stringify({ osm3s: { timestamp_osm_base: '2026-12-24T08:37:19Z' }, elements: [
      { type: 'way', id: 555, center: { lat: 49.705, lon: 4.945 }, tags: { construction: 'residential', name: 'Lotissement des Halles', start_date: '2026-11-02' } },
      { type: 'node', id: 777, lat: 49.6948, lon: 4.9301, tags: { railway: 'station', name: lat > 48 ? 'Gare de Sedan' : 'Gare de Lyon' } },
    ] }), { status: 200 });
    if (u.includes('proxy.transport.data.gouv.fr')) return new Response(SIRI_XML.replace(/Sedan/g, lat > 48 ? 'Sedan' : 'Lyon'), { status: 200, headers: { 'Content-Type': 'application/xml' } });
    throw new Error(`URL inattendue ${u}`);
  };
}

const dossierSedan = {
  scenario: 'implantation', bestCode: '08409', dept: '08',
  rows: [{ code: '08409', nom: 'Sedan', pop: 16000, centre: { lat: 49.7019, lon: 4.9403 }, plu: { zone: 'Ub', typezone: 'U', libelle: 'zone urbaine', date: '2026-11-01' } }],
  equipe: {
    inseeSeries: { byCode: { '08409': { pop: { '2018': 16400, '2019': 16300, '2020': 16000, '2021': 15900, '2022': 16000 } } } },
    dvfAnnees: { byCode: { '08409': { 2024: { median: 1200 }, 2025: { median: 1320 } } } },
    actualites: { articles: [] },
  },
};
const dossierLyon = {
  scenario: 'sante', bestCode: '69123', dept: '69',
  rows: [{ code: '69123', nom: 'Lyon', pop: 520000, centre: { lat: 45.758, lon: 4.8351 }, plu: { zone: 'Ua', typezone: 'U', libelle: 'zone urbaine dense', date: '2026-10-15' } }],
  equipe: { inseeSeries: { byCode: { '69123': { pop: { 2018: 515000, 2024: 520000 } } } }, actualites: { articles: [] } },
};

test('étape 76 : registres officiels compacts — RNE, QPV, Omphale, PIB, blocages datés', () => {
  const d08 = lire('officiel/officiel-08.json');
  assert.equal(d08.rne['08409'].conseillers, 33);
  assert.equal(d08.rne['08409'].femmesPct, 51.5);
  assert.ok(d08.rne['08409'].maire?.nom);
  assert.equal(d08.qpv.filter((q) => q.commune === 'Sedan').length, 3);
  assert.ok(d08.qpv.some((q) => q.nom === 'Torcy Cités' && q.contours.some((r) => r.length >= 4 && r[0][0] > 4.8 && r[0][0] < 5.1)));
  assert.equal(d08.omphale.nom, 'Ardennes');
  assert.ok(d08.omphale.pop[2023] > d08.omphale.pop[2030], 'Omphale Ardennes : baisse 2023→2030');
  assert.equal(d08.gdpRegion.region, 'Grand Est');
  assert.ok(d08.gdpRegion.valeurM > 150000);
  assert.ok(d08.meta.blocages.some((b) => /Sitadel/.test(b.source) && b.statut === 400 && /2026-12-30/.test(b.raison)));
  assert.ok(d08.meta.blocages.some((b) => /Vigilance/.test(b.source) && b.statut === 401 && /Missing Credentials/.test(b.raison)));
  const d69 = lire('officiel/officiel-69.json');
  assert.equal(d69.rne['69123'].conseillers, 73);
  assert.equal(d69.omphale.nom, 'Rhône');
  assert.ok(d69.omphale.pop[2030] > d69.omphale.pop[2023], 'Omphale Rhône : hausse 2023→2030');
  assert.equal(d69.gdpRegion.region, 'Auvergne-Rhône-Alpes');
  assert.ok(d69.gdpRegion.valeurM > 250000);
  assert.ok(d69.qpv.some((q) => /^Lyon/i.test(q.commune)));
});

test('étape 76 : contexte Sedan — RNE, QPV avec géométrie, OSM, SNCF, seuils de crue, Omphale, PIB, budget ≤ 10', async () => {
  const env = envAvec({ '/atlas/referentiels/iris/iris-02.json': FIXTURE_IRIS_08 });
  const ctx = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env, fetchImpl: fetchFrance(), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.ok(ctx.sousRequetes <= 10, `budget ${ctx.sousRequetes}`);
  assert.equal(ctx.comptes.plafond, 10);
  assert.equal(ctx.officiel.ok, true);
  assert.equal(ctx.officiel.rne.conseillers, 33);
  assert.ok(ctx.officiel.rne.maire.nom);
  assert.ok(ctx.officiel.qpvCommune.length === 3);
  const urba = ctx.dimensions.find((d) => d.id === 'urbanisme');
  assert.ok(urba.faits.some((f) => /PLU\/GPU/.test(f.libelle) && /apicarto\.ign\.fr/.test(f.url)));
  assert.ok(urba.faits.some((f) => /QPV 2024/.test(f.libelle) && /Torcy Cités/.test(f.valeur) && /data\.gouv\.fr/.test(f.url)));
  const cha = ctx.dimensions.find((d) => d.id === 'chantiers');
  assert.ok(cha.faits.some((f) => /Chantier OSM/.test(f.libelle) && /Lotissement des Halles/.test(f.libelle) && /start_date=2026-11-02/.test(f.valeur) && /openstreetmap\.org/.test(f.url)));
  assert.ok(cha.faits.some((f) => /Gare OSM/.test(f.libelle) && /Gare de Sedan/.test(f.libelle)));
  assert.ok(cha.faits.some((f) => /Alerte SNCF/.test(f.libelle) && /Travaux en gare de Sedan/.test(f.libelle) && /2026-12-24T06:00/.test(f.valeur)));
  const pol = ctx.dimensions.find((d) => d.id === 'politique');
  assert.ok(pol.faits.some((f) => /RNE/.test(f.libelle) && /33 conseillers/.test(f.valeur) && /51\.5 %/.test(f.valeur) && /data\.gouv\.fr/.test(f.url)));
  assert.ok(ctx.eau.seuils.ok);
  assert.equal(ctx.eau.seuils.valeurs[0].valeurMm, 5570);
  assert.ok(ctx.eauDimension.faits.some((f) => /Seuils de crue/.test(f.libelle) && /5570 mm/.test(f.valeur) && /hydro\.eaufrance\.fr/.test(f.url)));
  assert.ok(ctx.projectionsDimension.faits.some((f) => /Omphale/.test(f.libelle) && /Ardennes/.test(f.libelle) && /266 milliers en 2023/.test(f.valeur)));
  assert.ok(ctx.projectionsDimension.faits.some((f) => /PIB régional/.test(f.libelle) && /Grand Est/.test(f.libelle) && /193\s*114/.test(f.valeur)));
  assert.ok(ctx.blocages.some((b) => /Sitadel/.test(b.source)));
  assert.ok(ctx.dimensions.find((d) => d.id === 'meteo').manque.includes('401'));
  const inds = indicateursContexte(ctx, null);
  const qpvInd = inds.find((i) => i.id === 'ctx-qpv');
  assert.ok(qpvInd && qpvInd.valeurs.length >= 3);
  assert.ok(qpvInd.valeurs[0].contours[0].length >= 4, 'polygone QPV réel présent');
  assert.ok(inds.some((i) => i.id === 'ctx-chantiers-osm' && i.valeurs[0].lieu === 'Lotissement des Halles'));
  // Chaque fait officiel nouveau porte source, date et URL.
  for (const f of [...cha.faits, ...pol.faits, ...ctx.eauDimension.faits, ...ctx.projectionsDimension.faits].filter((x) => !/non lues|non lus/.test(x.valeur))) {
    assert.ok(f.source && f.date && f.url, `fait incomplet : ${f.libelle} / ${f.source} / ${f.date} / ${f.url}`);
  }
});

test('étape 76 : 50 000 scénarios chronométrés avec Omphale et seuil de crue — scénario changé avant/après', async () => {
  const env = envAvec({ '/atlas/referentiels/iris/iris-08.json': FIXTURE_IRIS_08 });
  const ctxLyonEnv = envAvec({ '/atlas/referentiels/iris/iris-20.json': FIXTURE_IRIS_69 });
  const ctx = await collecterContexte({ dossier: dossierLyon, question: 'Maison de santé à Lyon ?', env: ctxLyonEnv, fetchImpl: fetchFrance({ lat: 45.758, lon: 4.8351 }), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.ok(ctx.sousRequetes <= 10);
  assert.equal(ctx.officiel.rne.conseillers, 73);
  assert.ok(ctx.officiel.qpvCommune.length >= 1);
  const sim = simulerMasse({ question: 'Maison de santé à Lyon ?', dossier: dossierLyon, contexte: ctx });
  assert.equal(sim.n, NB_SCENARIOS);
  assert.ok(sim.tempsMs < 5000, `50 000 tirages en ${sim.tempsMs} ms`);
  assert.ok(sim.graine > 0 && sim.mediane > sim.p10 && sim.p90 > sim.mediane);
  const omph = sim.parametres.find((p) => p.id === 'projection_omphale');
  assert.ok(omph?.used && omph.min < omph.max && /Omphale/.test(omph.source));
  assert.ok(sim.sensibilite.some((s) => s.id === 'projection_omphale' && s.swingPct > 0));
  const eau = sim.parametres.find((p) => p.id === 'hauteur_eau');
  assert.equal(eau.seuilCrueMm, 5570);
  assert.ok(/seuil de crue publié 5570/.test(eau.hypothesis));
  // Le scénario change bien par rapport à une passe sans projection officielle Omphale.
  const ctxSans = { ...ctx, officiel: { ...ctx.officiel, omphale: null } };
  const simSans = simulerMasse({ question: 'Maison de santé à Lyon ?', dossier: dossierLyon, contexte: ctxSans });
  assert.notEqual(sim.mediane, simSans.mediane, 'Omphale change la médiane');
  assert.notEqual(sim.p90, simSans.p90, 'Omphale change P90');
  assert.equal(simSans.parametres.find((p) => p.id === 'projection_omphale').used, false);
  const res = await repondreContexteDecisif({ question: 'Maison de santé à Lyon ?', dossier: dossierLyon }, { env: ctxLyonEnv, fetchImpl: fetchFrance({ lat: 45.758, lon: 4.8351 }), requestUrl: 'https://atlas.test/', maxNet: 10, n: 50000 });
  assert.equal(res.ok, true);
  assert.equal(res.scenariosMasse.n, 50000);
  assert.ok(/Projection de population Omphale/.test(res.texte));
  assert.ok(/Seuils de crue publiés/.test(res.texte));
  assert.ok(/Sources fermées ou bloquées/.test(res.texte));
  assert.ok(/50\s*000 scénarios/.test(res.texte));
  void env;
});

const NOMINATIM_SYD = { name: 'Sydney', display_name: 'Sydney, New South Wales, Australia', address: { city: 'Sydney', state: 'New South Wales', country: 'Australia', country_code: 'au' }, extratags: { wikipedia: 'en:Sydney', website: 'https://www.cityofsydney.nsw.gov.au/', wikidata: 'Q3130' } };
const NOMINATIM_BCN = { name: 'Barcelona', display_name: 'Barcelona, Catalunya, España', address: { city: 'Barcelona', state: 'Catalunya', country: 'España', country_code: 'es' }, extratags: { wikipedia: 'ca:Barcelona', website: 'https://www.barcelona.cat/', wikidata: 'Q1492' } };

function fetchSocrataSydney(url) {
  const u = String(url);
  if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 24.1, precipitation: 0 }, daily: { time: ['2026-12-24'], temperature_2m_max: [27], temperature_2m_min: [19], precipitation_sum: [0] } }), { status: 200 });
  if (u.includes('nominatim.openstreetmap.org')) return new Response(JSON.stringify(NOMINATIM_SYD), { status: 200 });
  if (u.includes('en.wikipedia.org')) return new Response(JSON.stringify({ title: 'Sydney', extract: 'Sydney is the capital city of New South Wales, Australia.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Sydney' } } }), { status: 200 });
  if (u.includes('api.us.socrata.com')) return new Response(JSON.stringify({ resultSetSize: 1, results: [{ resource: { name: 'Nova Scotia Ambient Ozone — Sydney', description: 'Air quality in Nova Scotia', updatedAt: '2026-08-20T15:39:00.000Z', id: '7nff-dbje' }, metadata: { domain: 'data.novascotia.ca' }, permalink: 'https://data.novascotia.ca/d/7nff-dbje' }] }), { status: 200 });
  if (u.includes('api.eu.socrata.com')) return new Response(JSON.stringify({ resultSetSize: 0, results: [] }), { status: 200 });
  if (u.includes('bing.com/news/search')) return new Response('<rss><channel><item><title>Sydney construction update</title><link>https://news.example.au/sydney-works</link><pubDate>Wed, 23 Dec 2026 08:00:00 GMT</pubDate><description>Road works in Sydney</description></item></channel></rss>', { status: 200 });
  if (u.includes('overpass-api.de')) return new Response(JSON.stringify({ osm3s: { timestamp_osm_base: '2026-12-24T08:00:00Z' }, elements: [{ type: 'node', id: 42, lat: -33.87, lon: 151.21, tags: { railway: 'station', name: 'Sydney Central' } }] }), { status: 200 });
  throw new Error(`URL inattendue ${u}`);
}
function fetchSocrataBcn(url) {
  const u = String(url);
  if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 15.1, precipitation: 0 }, daily: { time: ['2026-12-24'], temperature_2m_max: [17], temperature_2m_min: [9], precipitation_sum: [0] } }), { status: 200 });
  if (u.includes('nominatim.openstreetmap.org')) return new Response(JSON.stringify(NOMINATIM_BCN), { status: 200 });
  if (u.includes('ca.wikipedia.org')) return new Response(JSON.stringify({ title: 'Barcelona', extract: 'Barcelona és la capital de Catalunya.', content_urls: { desktop: { page: 'https://ca.wikipedia.org/wiki/Barcelona' } } }), { status: 200 });
  if (u.includes('api.us.socrata.com')) return new Response(JSON.stringify({ resultSetSize: 0, results: [] }), { status: 200 });
  if (u.includes('api.eu.socrata.com')) return new Response(JSON.stringify({ resultSetSize: 1, results: [{ resource: { name: 'Base cartogràfica del Pla territorial metropolità de Barcelona', description: 'Planejament territorial de Barcelona', updatedAt: '2026-03-04T10:00:00.000Z', id: 'mxhd-xt47' }, metadata: { domain: 'opendata-ajuntament.barcelona.cat' }, permalink: 'https://opendata-ajuntament.barcelona.cat/d/mxhd-xt47' }] }), { status: 200 });
  if (u.includes('bing.com/news/search')) return new Response('<rss><channel><item><title>Obres a Barcelona</title><link>https://news.example.cat/bcn-obres</link><pubDate>Tue, 23 Dec 2026 10:00:00 GMT</pubDate><description>Obres al centre</description></item></channel></rss>', { status: 200 });
  if (u.includes('overpass-api.de')) return new Response(JSON.stringify({ osm3s: { timestamp_osm_base: '2026-12-24T08:00:00Z' }, elements: [{ type: 'way', id: 99, center: { lat: 41.39, lon: 2.17 }, tags: { highway: 'construction', name: 'Carrer Tallers' } }] }), { status: 200 });
  throw new Error(`URL inattendue ${u}`);
}
const dossierSydney = { scenario: 'implantation', bestCode: '', dept: '', rows: [{ code: 'SYD', nom: 'Sydney', pop: 5300000, centre: { lat: -33.8688, lon: 151.2093 } }], equipe: { actualites: { articles: [] } } };
const dossierBcn = { scenario: 'implantation', bestCode: '', dept: '', rows: [{ code: 'BCN', nom: 'Barcelona', pop: 1700000, centre: { lat: 41.3874, lon: 2.1686 } }], equipe: { actualites: { articles: [] } } };

test('étape 76 : découverte hors France — Sydney rejette le faux homonyme et remplace la source morte, Barcelone retient le portail local', async () => {
  const src = readFileSync('scripts/atlas-contexte-decisif.mjs', 'utf8');
  for (const interdit of ['Australia', 'New South Wales', 'Barcelona', 'Catalunya']) assert.ok(!src.includes(interdit), `aucun pays/ville codé en dur : ${interdit}`);
  const env = envAvec();
  const ctxS = await collecterContexte({ dossier: dossierSydney, question: 'Ouvrir une clinique ?', env, fetchImpl: fetchSocrataSydney, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(ctxS.lieu.pays, 'pays non déterminé');
  assert.equal(ctxS.decouverte.pays, 'Australia');
  assert.equal(ctxS.decouverte.language, 'en');
  assert.equal(ctxS.decouverte.socrata.accepted.length, 0);
  assert.ok(ctxS.decouverte.socrata.tested.length >= 2);
  assert.ok(ctxS.decouverte.socrata.tested[0].rejetes >= 1);
  assert.ok(ctxS.decouverte.presse.length === 1 && /news\.example\.au/.test(ctxS.decouverte.presse[0].url));
  assert.ok(ctxS.decouverte.cheminRemplacement.some((x) => /0 jeu correspondant/.test(x) && /remplacement retenu/i.test(x)));
  assert.ok(ctxS.dimensions.find((d) => d.id === 'urbanisme').faits.some((f) => /Wikipédia/.test(f.source)));
  assert.ok(ctxS.dimensions.find((d) => d.id === 'chantiers').faits.some((f) => /Gare OSM/.test(f.libelle)));
  assert.ok(ctxS.sousRequetes <= 10);
  assert.ok(ctxS.eau.ok === false && ctxS.iris.ok === false);
  const indsS = indicateursContexte(ctxS, null);
  assert.ok(indsS.some((i) => i.id === 'ctx-meteo'));
  const synthS = await repondreContexteDecisif({ question: 'Ouvrir une clinique ?', dossier: dossierSydney }, { env, fetchImpl: fetchSocrataSydney, requestUrl: 'https://atlas.test/', maxNet: 10, n: 2000 });
  assert.ok(/Découverte hors France/.test(synthS.texte) && /Socrata/.test(synthS.texte));

  const ctxB = await collecterContexte({ dossier: dossierBcn, question: 'Ouvrir un commerce ?', env, fetchImpl: fetchSocrataBcn, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(ctxB.decouverte.pays, 'España');
  assert.equal(ctxB.decouverte.language, 'ca');
  assert.equal(ctxB.decouverte.socrata.accepted.length, 1);
  assert.equal(ctxB.decouverte.socrata.accepted[0].domain, 'opendata-ajuntament.barcelona.cat');
  assert.ok(ctxB.decouverte.socrata.accepted[0].url.includes('opendata-ajuntament.barcelona.cat'));
  assert.ok(ctxB.decouverte.cheminRemplacement.some((x) => /source locale officielle retenue/.test(x)));
  assert.ok(ctxB.dimensions.find((d) => d.id === 'urbanisme').faits.some((f) => /Jeu local découvert/.test(f.libelle) && /06-03-04/.test('') === false && /2026-03-04/.test(f.date)));
  assert.ok(ctxB.dimensions.find((d) => d.id === 'chantiers').faits.some((f) => /Chantier OSM — Carrer Tallers/.test(f.libelle)));
  const simB = simulerMasse({ question: 'Ouvrir un commerce ?', dossier: dossierBcn, contexte: ctxB });
  assert.equal(simB.n, 50000);
  assert.ok(simB.parametres.find((p) => p.id === 'projection_omphale').used === false);
  assert.ok(simB.parametres.filter((p) => p.used).every((p) => !p.unknown));
});

test('étape 76 : route contexte maxNet 10, UI polygones QPV, module au manifeste', () => {
  const worker = readFileSync('scripts/site-worker.mjs', 'utf8');
  assert.ok(/maxNet: 10,\s*n: 50000/.test(worker));
  const deploy = JSON.parse(readFileSync('site-deploy.json', 'utf8'));
  assert.ok(JSON.stringify(deploy).includes('atlas-contexte-decisif.mjs'));
  const ui = readFileSync('public/atlas/dossier-atelier.js', 'utf8');
  assert.ok(ui.includes('contours') && ui.includes('communes') && ui.includes('Périmètre officiel'));
  const build = readFileSync('scripts/atlas-registres-build.mjs', 'utf8');
  assert.ok(build.includes('repertoire-national-des-elus-1') && build.includes('quartiers-prioritaires-de-la-politique-de-la-ville-qpv') && build.includes('Structure_CE.xlsx'));
});

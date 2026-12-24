import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collecterContexte, simulerMasse } from '../scripts/atlas-contexte-decisif.mjs';

const maintenant = Date.now();
const debutIso = new Date(maintenant - 3600000).toISOString();
const finIso = new Date(maintenant + 3600000).toISOString();
const BISON_XML = `<?xml version="1.0"?><d2:payload xmlns:ns2="http://datex2.eu/schema/2/2_0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><ns2:situationRecord xsi:type="ns2:MaintenanceWorks"><ns2:overallStartTime>${debutIso}</ns2:overallStartTime><ns2:overallEndTime>${finIso}</ns2:overallEndTime><ns2:groupOfLocations><ns2:pointCoordinates><ns2:latitude>44.65</ns2:latitude><ns2:longitude>1.05</ns2:longitude></ns2:pointCoordinates></ns2:groupOfLocations><ns2:generalPublicComment><ns2:comment><ns2:values><ns2:value>D660 — chantier</ns2:value></ns2:values></ns2:comment></ns2:generalPublicComment></ns2:situationRecord></d2:payload>`;
const REGULARITE = Array.from({ length: 12 }, (_, i) => ({ date: `2026-${String(12 - i).padStart(2, '0')}`, region: 'Nouvelle Aquitaine', taux_de_regularite: 83.85, nombre_de_trains_programmes: 18000, nombre_de_trains_annules: 500, nombre_de_trains_en_retard_a_l_arrivee: 2000 }));

function pack24(extra = {}) {
  return {
    dept: '24', readAt: '2026-12-24T09:53:10.000Z',
    meta: { rne: { maj: '2026-12-20' }, blocages: [], gtfs: { nom: 'transport.data.gouv.fr' } },
    rne: { '24386': { nom: "Saint-Cernin-de-l'Herm", conseillers: 11, femmesPct: 45.5, ageMoyen: 62, maire: { nom: 'Daniel Conchou' } } },
    qpv: [], omphale: null, gdpRegion: { region: 'Nouvelle-Aquitaine', valeurM: 120000, nuts: 'FRI', updated: '2026', source: 'Eurostat', url: 'https://ec.europa.eu/eurostat' },
    normales: { dep: '24', nom: 'Périgueux', monthlyTemp: Array(12).fill(12), annualTemp: 12, source: 'Open-Meteo Climate', sourceUrl: 'https://open-meteo.com/', readAt: '2026-12-15' },
    iris: {
      source: { nom: 'INSEE — RP 2022 et FiLoSoFi 2021 IRIS', url: 'https://www.insee.fr/fr/statistiques/8229323', date: '2022 / 2021' },
      communes: { '24386': [{ i: '243860000', l: "Saint-Cernin-de-l'Herm", m: "saint cernin de l herm", n: 195, r: null, z: null, lat: 44.65281, lon: 1.04323 }] },
      revenuCommune: { '24386': { r: 18110, an: 2021 } }, revenuDept: { r: 21410, an: 2021 },
    },
    revenuMetro: { r: 23080, an: 2021 },
    bisonRegions: [], gtfs: null, pacifique: null,
    vigicrues: { features: [] }, hydroStations: { '24386': null },
    ...extra,
  };
}
const env = (pack) => ({ ASSETS: { fetch: async (req) => { const p = new URL(req.url, 'https://atlas.test').pathname; if (p.includes('/officiel/officiel-24.json')) return new Response(JSON.stringify(pack), { status: 200 }); return new Response('{}', { status: 404 }); } } });
const dossier = { scenario: 'commerce', bestCode: '24386', dept: '24', rows: [{ code: '24386', dept: '24', nom: "Saint-Cernin-de-l'Herm", pop: 193, centre: { lat: 44.6545, lon: 1.0491 }, plu: { zone: 'U', typezone: 'U', date: '2024-01-01', source: 'PLU test' } }], equipe: { actualites: { articles: [] } } };

function fetchMock({ bisonPanne = false } = {}) {
  let bisonEssais = 0;
  return async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 6, precipitation: 0 }, daily: { time: ['2026-12-24', '2026-12-25'], temperature_2m_max: [8, 7], temperature_2m_min: [1, 0], precipitation_sum: [0, 2] } }), { status: 200 });
    if (u.includes('overpass')) return new Response(JSON.stringify({ osm3s: { timestamp_osm_base: '2026-12-24T08:00:00Z' }, elements: [] }), { status: 200 });
    if (u.includes('proxy.transport.data.gouv.fr')) return new Response('<Siri></Siri>', { status: 200 });
    if (u.includes('tipi.bison-fute.gouv.fr')) {
      if (bisonPanne && u.includes('/RRN/')) { bisonEssais += 1; return new Response('gateway error', { status: 525 }); }
      if (bisonPanne && u.includes('/ZONE-TEST/')) return new Response(BISON_XML, { status: 200, headers: { 'Content-Type': 'application/xml' } });
      return new Response(BISON_XML, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    }
    if (u.includes('regularite-mensuelle-ter')) return new Response(JSON.stringify({ total_count: 12, results: REGULARITE }), { status: 200 });
    if (u.includes('liste-des-ponts-route')) return new Response(JSON.stringify({ total_count: 0, results: [] }), { status: 200 });
    if (u.includes('apicarto.ign.fr')) throw new Error('PLU déjà fourni au dossier');
    if (u.includes('public-api.meteofrance.fr')) throw new Error('jeton absent : aucun appel vigilance attendu');
    if (u.includes('data.statistiques.developpement-durable.gouv.fr')) throw new Error('Sitadel2 ne doit pas être appelé avant le 2026-12-30T07:45Z');
    throw new Error(`URL inattendue ${u}`);
  };
}

test('étape 78 : revenu IRIS absent → repli commune FiLoSoFi avec échelle écrite, utilisé par le scénario', async () => {
  const ctx = await collecterContexte({ dossier, question: 'Ouvrir un commerce ?', env: env(pack24()), fetchImpl: fetchMock(), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(ctx.iris.ok, true);
  assert.equal(ctx.iris.fallback.echelle, 'commune');
  assert.match(ctx.iris.fallback.libelle, /revenu commune 2021, INSEE FiLoSoFi, IRIS non publié/);
  assert.equal(ctx.iris.commune.revenuMedian, 18110);
  assert.equal(ctx.iris.reference.revenuMedian, 21410);
  const ineg = ctx.dimensions.find((d) => d.id === 'inegalites');
  const fait = ineg.faits.find((f) => /Revenu médian commune/.test(f.libelle));
  assert.ok(fait, 'fait revenu commune présent');
  assert.match(fait.valeur, /18.?110 €\/an/);
  assert.match(fait.valeur, /revenu commune 2021, INSEE FiLoSoFi, IRIS non publié/);
  assert.match(fait.echelle ?? fait.valeur, /commune/);
  const sim = simulerMasse({ question: 'Ouvrir un commerce ?', dossier, contexte: ctx, n: 50000 });
  const p = sim.parametres.find((x) => x.id === 'revenu_iris');
  assert.equal(p.used, true);
  assert.equal(p.echelle, 'commune');
  assert.equal(p.valeurSource, 18110);
  assert.ok(Math.abs(p.tendance - 0.85) < 0.01, `ratio ${p.tendance}`);
  assert.match(p.hypothesis, /valeur unique, aucune plage IRIS inventée/);
  const ctxSans = { ...ctx, iris: { ...ctx.iris, fallback: null, commune: null } };
  const simSans = simulerMasse({ question: 'Ouvrir un commerce ?', dossier, contexte: ctxSans, n: 50000 });
  assert.equal(simSans.parametres.find((x) => x.id === 'revenu_iris').used, false);
  assert.notEqual(sim.mediane, simSans.mediane, 'le revenu nouvellement trouvé change la médiane');
  assert.ok(sim.sensibilite.some((s) => s.id === 'revenu_iris' && /0\.85/.test(s.plage)), 'la sensibilité dit l’échelle et la valeur');
});

test('étape 78 : Bison Futé HTTP 525 → reprise bornée (2 essais) puis flux DATEX II régional, chemin écrit', async () => {
  const pack = pack24({ bisonRegions: [{ nom: 'ZONE-TEST', url: 'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/ZONE-TEST/content.xml', bbox: { minLat: 44, maxLat: 45, minLon: 0, maxLon: 2 } }] });
  const ctx = await collecterContexte({ dossier, question: 'Ouvrir un commerce ?', env: env(pack), fetchImpl: fetchMock({ bisonPanne: true }), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.ok(ctx.sousRequetes <= 10, `budget ${ctx.sousRequetes}`);
  assert.equal(ctx.bison.ok, true);
  assert.equal(ctx.bison.repli, 'ZONE-TEST');
  assert.equal(ctx.bison.total, 1);
  assert.equal(ctx.bison.chemin.filter((c) => c.etape === 'flux national' || c.etape === 'reprise bornée').length, 2, 'deux essais bornés sur le RRN');
  assert.ok(ctx.bison.chemin.some((c) => c.etape === 'remplacement régional' && c.zone === 'ZONE-TEST' && c.ok));
  const cha = ctx.dimensions.find((d) => d.id === 'chantiers');
  assert.ok(cha.faits.some((f) => /flux régional ZONE-TEST/.test(f.source) && /D660/.test(f.valeur)));
  assert.match(cha.manque, /repli régional ZONE-TEST/);
});

test('étape 78 : agrégats statiques France entière — échelles de revenu, GTFS, Bison régional, Pacifique, sources au build', async () => {
  const build = readFileSync('scripts/atlas-registres-build.mjs', 'utf8');
  for (const attendu of ['chargerRevenus', 'buildGtfs', 'buildBisonRegions', 'buildPacifique', 'revenuCommune', 'revenuDept', 'bisonRegions', 'pacifique']) assert.ok(build.includes(attendu), `build : ${attendu}`);
  const src = readFileSync('scripts/atlas-contexte-decisif.mjs', 'utf8');
  for (const attendu of ['ISPF', 'ISEE', 'STSEE', 'GTFS statique', 'reprise bornée', 'remplacement régional', 'revenu commune', 'base départementale', '2[AB]']) assert.ok(src.includes(attendu), `source : ${attendu}`);
  const p2b = JSON.parse(readFileSync('public/atlas/referentiels/officiel/officiel-2B.json', 'utf8'));
  assert.ok(p2b.iris.communes['2B069']?.length > 0, 'IRIS Corse 2B069 présent dans l’agrégat');
  const d24 = JSON.parse(readFileSync('public/atlas/referentiels/officiel/officiel-24.json', 'utf8'));
  assert.ok(d24.iris.revenuCommune['24386'].r > 0, 'revenu commune 24386 présent');
  assert.ok(d24.iris.revenuDept.r > 0);
  assert.ok(d24.bisonRegions.length >= 1);
  assert.ok(Object.keys(d24.gtfs?.parCommune || {}).length > 0);
  for (const d of ['986', '988']) { const p = JSON.parse(readFileSync(`public/atlas/referentiels/officiel/officiel-${d}.json`, 'utf8')); assert.ok(p.pacifique?.parCommune && Object.keys(p.pacifique.parCommune).length >= 2, `pacifique ${d}`); }
  const p987 = JSON.parse(readFileSync('public/atlas/referentiels/officiel/officiel-987.json', 'utf8'));
  assert.ok(p987.pacifique.monthly.serie.length >= 12 && p987.pacifique.population.serie.length >= 5 && p987.pacifique.emploi.serie.length >= 5);
});

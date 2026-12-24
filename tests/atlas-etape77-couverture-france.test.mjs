import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { collecterContexte, simulerMasse, repondreContexteDecisif, indicateursContexte } from '../scripts/atlas-contexte-decisif.mjs';

const lire = (p) => { const f = `public/atlas/referentiels/${p}`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const envAvec = (extra = {}) => ({ ...extra, ASSETS: { fetch: async (req) => { const path = new URL(req.url, 'https://atlas.test').pathname; const data = lire(path.replace('/atlas/referentiels/', '')); return data ? new Response(JSON.stringify(data), { status: 200 }) : new Response('{}', { status: 404 }); } } });

const maintenant = Date.now();
const debutIso = new Date(maintenant - 3600000).toISOString();
const finIso = new Date(maintenant + 3600000).toISOString();
const BISON_XML = `<?xml version="1.0"?><d2:payload xmlns:d2="http://datex2.eu/schema/2/2_0" xmlns:ns2="http://datex2.eu/schema/2/2_0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<ns2:situationRecord xsi:type="ns2:MaintenanceWorks"><ns2:overallStartTime>${debutIso}</ns2:overallStartTime><ns2:overallEndTime>${finIso}</ns2:overallEndTime><ns2:groupOfLocations><ns2:pointCoordinates><ns2:latitude>49.705</ns2:latitude><ns2:longitude>4.945</ns2:longitude></ns2:pointCoordinates></ns2:groupOfLocations><ns2:generalPublicComment><ns2:comment><ns2:values><ns2:value>Chantier de génie civil routier N43</ns2:value><ns2:value>DIR Grand Est</ns2:value></ns2:values></ns2:comment></ns2:generalPublicComment></ns2:situationRecord>
<ns2:situationRecord xsi:type="ns2:Accident"><ns2:overallStartTime>${debutIso}</ns2:overallStartTime><ns2:groupOfLocations><ns2:pointCoordinates><ns2:latitude>49.710</ns2:latitude><ns2:longitude>4.950</ns2:longitude></ns2:pointCoordinates></ns2:groupOfLocations><ns2:generalPublicComment><ns2:comment><ns2:values><ns2:value>Accident N43</ns2:value></ns2:values></ns2:comment></ns2:generalPublicComment></ns2:situationRecord>
<ns2:situationRecord xsi:type="ns2:Accident"><ns2:overallStartTime>${debutIso}</ns2:overallStartTime><ns2:overallEndTime>${finIso}</ns2:overallEndTime><ns2:groupOfLocations><ns2:pointCoordinates><ns2:latitude>48.8566</ns2:latitude><ns2:longitude>2.3522</ns2:longitude></ns2:pointCoordinates></ns2:groupOfLocations></ns2:situationRecord>
</d2:payload>`;

const SIRI_XML = `<Siri><PtSituationElement><StartTime>${debutIso}</StartTime><Summary xml:lang="FR">Travaux en gare de Sedan</Summary><Description xml:lang="FR">Interruption en gare de Sedan.</Description></PtSituationElement></Siri>`;
const REGULARITE = [91.7, 90.3, 89.1, 92.4, 93.0, 91.2, 88.6, 90.0, 91.4, 92.8, 90.5, 90.3];

function fetchMock({ token = false } = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 4.2, precipitation: 0.4 }, daily: { time: ['2026-12-24', '2026-12-25'], temperature_2m_max: [5, 3], temperature_2m_min: [-1, 0], precipitation_sum: [3.5, 8.2] } }), { status: 200 });
    if (u.includes('/observations_tr')) return new Response(JSON.stringify({ data: [{ grandeur_hydro: 'H', resultat_obs: 1180, date_obs: '2026-12-24T09:00:00Z' }, { grandeur_hydro: 'H', resultat_obs: 1120, date_obs: '2026-12-24T08:00:00Z' }, { grandeur_hydro: 'H', resultat_obs: 1290, date_obs: '2026-12-24T05:00:00Z' }] }), { status: 200 });
    if (u.includes('/stationhydro/') && u.includes('/seuils')) return new Response('<html><div data-threshold-values="[{&quot;value&quot;:5570,&quot;stationCode&quot;:&quot;B502001001&quot;,&quot;tolerance&quot;:0,&quot;activationDate&quot;:&quot;2014-06-18T09:48:14Z&quot;}]"></div></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    if (u.includes('overpass') && (opts.method === 'POST')) return new Response(JSON.stringify({ osm3s: { timestamp_osm_base: '2026-12-24T08:37:19Z' }, elements: [
      { type: 'way', id: 901, geometry: [{ lat: 49.702, lon: 4.940 }, { lat: 49.704, lon: 4.944 }, { lat: 49.706, lon: 4.948 }], tags: { highway: 'construction', name: 'Rue des Halles', start_date: '2026-11-02' } },
      { type: 'node', id: 777, lat: 49.6948, lon: 4.9301, tags: { railway: 'station', name: 'Gare de Sedan' } },
    ] }), { status: 200 });
    if (u.includes('proxy.transport.data.gouv.fr')) return new Response(SIRI_XML, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    if (u.includes('apicarto.ign.fr/api/gpu/zone-urba')) return new Response(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'Ub', typezone: 'U', libelong: 'Ub : zone urbaine mixte', datvalid: '20240930', idurba: '08409_PLU_20240930', gpu_timestamp: '2024-11-06T00:00:00Z' } }] }), { status: 200 });
    if (u.includes('tipi.bison-fute.gouv.fr')) return new Response(BISON_XML, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    if (u.includes('regularite-mensuelle-ter')) return new Response(JSON.stringify({ total_count: 12, results: REGULARITE.map((t, i) => ({ date: `2026-${String(12 - i).padStart(2, '0')}`, region: 'Grand Est', taux_de_regularite: t, nombre_de_trains_programmes: 44000, nombre_de_trains_annules: 2000, nombre_de_trains_en_retard_a_l_arrivee: 4000 })) }), { status: 200 });
    if (u.includes('liste-des-ponts-route')) return new Response(JSON.stringify({ total_count: 2, results: [{ obstacle: 'A203', code_ligne: '204000', pk: '156+198', geo_point_2d: { lat: 49.704, lon: 4.902 } }, { obstacle: 'N43', code_ligne: '204000', pk: '157+000', geo_point_2d: { lat: 49.71, lon: 4.95 } }] }), { status: 200 });
    if (u.includes('public-api.meteofrance.fr')) {
      if (!token) return new Response(JSON.stringify({ code: '900902', message: 'Missing Credentials' }), { status: 401 });
      if (!opts.headers?.apikey && !opts.headers?.Authorization) return new Response(JSON.stringify({ code: '900902', message: 'Missing Credentials' }), { status: 401 });
      return new Response(JSON.stringify({ update_time: '2026-12-24T06:00:00Z', vigilance: [{ domain_id: '08', couleur: 'orange', phenomene: 'vent', echeance: '2026-12-24T16:00:00Z' }] }), { status: 200 });
    }
    if (u.includes('data.statistiques.developpement-durable.gouv.fr')) throw new Error('Sitadel2 ne doit pas être appelé avant le 2026-12-30T07:45Z');
    throw new Error(`URL inattendue ${u}`);
  };
}

const dossierSedan = {
  scenario: 'implantation', bestCode: '08409', dept: '08',
  rows: [{ code: '08409', nom: 'Sedan', pop: 16000, centre: { lat: 49.7019, lon: 4.9403 } }],
  equipe: { actualites: { articles: [] } },
};

test('étape 77 : accès officiels branchés — GPU, Bison Futé/DIR, SNCF TER + ponts, Vigilance avec jeton, Sitadel2 daté, budget ≤10', async () => {
  const ctx = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env: envAvec({ METEO_FRANCE_TOKEN: 'jeton-test' }), fetchImpl: fetchMock({ token: true }), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.ok(ctx.sousRequetes <= 10, `budget ${ctx.sousRequetes}`);
  assert.equal(ctx.comptes.total, ctx.sousRequetes);
  assert.equal(ctx.pluGpu.ok, true);
  assert.equal(ctx.pluGpu.zone, 'Ub');
  assert.equal(ctx.pluGpu.idurba, '08409_PLU_20240930');
  assert.equal(ctx.bison.ok, true);
  assert.equal(ctx.bison.total, 2, 'seuls les événements à moins de 30 km comptent (Paris exclu)');
  assert.equal(ctx.bison.travaux, 1);
  assert.equal(ctx.bison.evenements[0].categorie, 'genie_civil');
  assert.equal(ctx.sncfTrafic.ok, true);
  assert.equal(ctx.sncfTrafic.region, 'Grand Est');
  assert.equal(ctx.sncfTrafic.taux, 91.7);
  assert.equal(ctx.sncfTrafic.serie.length, 12);
  assert.equal(ctx.vigilance.ok, true);
  assert.equal(ctx.vigilance.niveau, 'orange');
  assert.equal(ctx.vigilance.departement, '08');
  assert.equal(ctx.sitadel.ok, false);
  assert.equal(ctx.sitadel.appele, false);
  assert.equal(ctx.sitadel.reprise, '2026-12-30T07:45:00.000Z');
  assert.ok(/reprise/.test(ctx.blocages.find((b) => /Sitadel/.test(b.source)).raison));
  assert.ok(/reprise programmée au 2026-12-30/.test(ctx.sitadel.errors[0]));
  assert.equal(ctx.osm.constructions[0].trace.length, 3, 'géométrie linéaire OSM réelle');
  const urba = ctx.dimensions.find((d) => d.id === 'urbanisme');
  assert.ok(urba.faits.some((f) => /Zone PLU\/GPU/.test(f.libelle) && /Ub/.test(f.valeur) && /08409_PLU/.test(f.valeur)));
  const cha = ctx.dimensions.find((d) => d.id === 'chantiers');
  assert.ok(cha.faits.some((f) => /Bison Futé \/ DIR/.test(f.libelle) && /génie civil routier/.test(f.valeur)));
  assert.ok(cha.faits.some((f) => /Bison Futé — synthèse/.test(f.libelle) && /2 événement\(s\)/.test(f.valeur)));
  const meteo = ctx.dimensions.find((d) => d.id === 'meteo');
  assert.ok(meteo.faits.some((f) => /Vigilance Météo-France/.test(f.libelle) && /orange/.test(f.valeur)));
  const proj = ctx.projectionsDimension;
  assert.ok(proj.faits.some((f) => /Régularité mensuelle TER/.test(f.libelle) && /Grand Est/.test(f.libelle)));
  assert.ok(proj.faits.some((f) => /Bison Futé/.test(f.libelle)));
  assert.ok(ctx.couverture && ctx.couverture.resume.officiel > 0 && typeof ctx.couverture.parDimension.chantiers.officiel === 'number');
  assert.ok(ctx.couverture.parDimension.meteo.manquant === 0);
  // Géométries réelles posées : tracé linéaire OSM + points Bison + vigilance.
  const inds = indicateursContexte(ctx, null);
  const osmInd = inds.find((i) => i.id === 'ctx-chantiers-osm');
  assert.ok(osmInd && osmInd.valeurs[0].trace.length === 3);
  const bisInd = inds.find((i) => i.id === 'ctx-bison');
  assert.ok(bisInd && bisInd.valeurs.length === 2 && bisInd.valeurs[0].lat === 49.71);
  assert.ok(inds.some((i) => i.id === 'ctx-vigilance'));
  // Simulation : la régularité TER, les chantiers routiers et la vigilance entrent dans les tirages.
  const sim = simulerMasse({ question: 'Ouvrir une pharmacie ?', dossier: dossierSedan, contexte: ctx });
  assert.equal(sim.n, 50000);
  for (const id of ['regularite_ter', 'evenements_voirie', 'chantiers_routiers', 'vigilance_meteo']) assert.ok(sim.parametres.find((p) => p.id === id)?.used, `${id} doit être utilisé`);
  assert.ok(sim.sensibilite.some((s) => s.id === 'regularite_ter' && s.swingPct > 0));
  assert.ok(sim.tempsMs < 5000, `50 000 tirages en ${sim.tempsMs} ms`);
  assert.ok(sim.avantApres[1].variationPct !== 0);
  // Retirer la régularité TER change la médiane : fait officiel branché, chiffré avant/après.
  const ctxSansTer = { ...ctx, sncfTrafic: null };
  const simSansTer = simulerMasse({ question: 'Ouvrir une pharmacie ?', dossier: dossierSedan, contexte: ctxSansTer });
  assert.notEqual(sim.mediane, simSansTer.mediane, 'la régularité TER change la médiane');
  assert.equal(simSansTer.parametres.find((p) => p.id === 'regularite_ter').used, false);
});

test('étape 77 : jeton Météo-France absent — aucun appel réseau, vigilance dite non lue avec la raison, budget libéré', async () => {
  const ctx = await collecterContexte({ dossier: dossierSedan, question: 'Ouvrir une pharmacie ?', env: envAvec(), fetchImpl: fetchMock({ token: false }), requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.ok(ctx.sousRequetes <= 10);
  assert.equal(ctx.vigilance.ok, false);
  assert.equal(ctx.vigilance.tokenPresent, false);
  assert.ok(/jeton absent/.test(ctx.vigilance.errors[0]));
  assert.ok(/jeton absent|Météo-France/.test(ctx.dimensions.find((d) => d.id === 'meteo').manque));
  assert.ok(ctx.comptes.parSource.some((s) => /Vigilance Météo-France/.test(s.source) && s.appels === 0));
  // Sans jeton, le budget libéré permet de lire aussi les ponts-route SNCF.
  assert.equal(ctx.sncfOuvrages.ok, true);
  assert.equal(ctx.sncfOuvrages.total, 2);
  assert.ok(ctx.dimensions.find((d) => d.id === 'chantiers').faits.some((f) => /Génie civil SNCF/.test(f.libelle) && /2 pont\(s\)-route/.test(f.valeur)));
});

test('étape 77 : couverture France entière — script 100 communes, agrégats statiques, UI couverture et tracés, sources au build', async () => {
  const script = readFileSync('scripts/atlas-contexte-100-communes.mjs', 'utf8');
  for (const attendu of ['/api/ai/contexte-decisif', 'nbval', 'echecsParSource', 'httpStatus', 'geo.api.gouv.fr', 'isOutreMer', 'mulberry32', 'plafondRespecte']) assert.ok(script.includes(attendu), `script 100 communes : ${attendu}`);
  const src = readFileSync('scripts/atlas-contexte-decisif.mjs', 'utf8');
  for (const interdit of ['Sedan', 'Lyon', 'Paris', 'Marseille', 'Bordeaux']) assert.ok(!src.includes(interdit), `aucune commune codée en dur : ${interdit}`);
  assert.ok(src.includes('METEO_FRANCE_TOKEN') && src.includes('apikey: jeton') && !/apikey: token,\s*Authorization/.test(src));
  assert.ok(src.includes('public-api.meteofrance.fr') && src.includes('tipi.bison-fute.gouv.fr') && src.includes('regularite-mensuelle-ter') && src.includes('liste-des-ponts-route') && src.includes('apicarto.ign.fr/api/gpu/zone-urba'));
  assert.ok(/SITADEL_REPRISE = '2026-12-30T07:45:00\.000Z'/.test(src));
  assert.ok(src.includes('out geom 60') && src.includes('trace'));
  const build = readFileSync('scripts/atlas-registres-build.mjs', 'utf8');
  for (const attendu of ['chargerIris', 'chargerVigicrues', 'chargerHydro', 'METEO_FRANCE_TOKEN', 'NPNRU', 'GTFS statique par commune', 'reprise']) assert.ok(build.includes(attendu), `build : ${attendu}`);
  const ui = readFileSync('public/atlas/dossier-atelier.js', 'utf8');
  assert.ok(ui.includes('traces') && ui.includes('Couverture (officiel / presse / manquant)'));
  const exp = readFileSync('public/atlas/experience-integration.js', 'utf8');
  assert.ok(exp.includes('traces') && exp.includes('Géométries linéaires réelles'));
  // Agrégat statique : IRIS, Vigicrues, station Hub'Eau Précalculés dans officiel-XX.json (zéro appel runtime).
  const d08 = lire('officiel/officiel-08.json');
  assert.ok(d08.iris?.communes && Object.keys(d08.iris.communes).length > 100);
  assert.ok(d08.vigicrues?.features?.length > 0);
  assert.equal(d08.hydroStations['08409'].code, 'B502001001');
  assert.ok(d08.meta.blocages.some((b) => /ANRU|NPNRU/.test(b.source)));
  assert.ok(d08.meta.blocages.some((b) => /élection|nuance/i.test(b.source)));
  assert.ok(d08.meta.blocages.some((b) => /GTFS statique/.test(b.source)));
  // Hors France : aucune nouvelle source française n'est appelée.
  const dossierSyd = { scenario: 'implantation', bestCode: '', dept: '', rows: [{ code: 'SYD', nom: 'Sydney', pop: 5300000, centre: { lat: -33.8688, lon: 151.2093 } }], equipe: { actualites: { articles: [] } } };
  const fetchSyd = async (url) => { const u = String(url); if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 24, precipitation: 0 }, daily: { time: ['2026-12-24'], temperature_2m_max: [27], temperature_2m_min: [19], precipitation_sum: [0] } }), { status: 200 }); throw new Error('source française appelée hors France : ' + u); };
  const ctxS = await collecterContexte({ dossier: dossierSyd, question: 'Ouvrir une clinique ?', env: envAvec(), fetchImpl: fetchSyd, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(ctxS.bison, null);
  assert.equal(ctxS.sncfTrafic, null);
  assert.equal(ctxS.vigilance, null);
  assert.ok(ctxS.sousRequetes <= 10);
});

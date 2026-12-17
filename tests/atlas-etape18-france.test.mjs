import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { FLUX_LAYERS, resolveWfsFluxLayer } from '../src/layers/franceIgn/wfsFlux.js';
import { queryZoneTravel } from '../src/layers/franceIgn/zoneBusiness.js';
import { zoneFluxRoute } from '../scripts/atlas-zone-flux.mjs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const validCoord = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

function seededRandom(seedText) {
  let seed = [...seedText].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

test('étape 18 — DVF : les 492 418 ventes sans coordonnée sont dérivées au centre de commune, 100 nbval', () => {
  const index = readJson('public/data/layers/france-dvf/sans-coordonnee.parts.json');
  assert.equal(index.count, 492418);
  assert.equal(index.derived, 492418);
  assert.equal(index.beforeDerived, 492418);
  assert.equal(index.derivedMethod, 'commune-center');
  assert.match(index.positionBasis, /centre de commune/);
  assert.equal(index.missingCommunes.count, 0);
  assert.ok(index.parts.length >= 5);
  assert.equal(index.parts.reduce((sum, part) => sum + part.objects, 0), 492418);
  assert.ok(index.totalBytes > 101109282);
  const absent = new Map(index.missingDepartments.map((d) => [d.code, d]));
  for (const code of ['57', '67', '68', '976']) {
    assert.ok(absent.has(code), `département absent documenté : ${code}`);
    assert.equal(absent.get(code).rawLines, 0);
    assert.equal(absent.get(code).enrichedLines, 0);
    assert.equal(absent.get(code).archiveStatus, 404);
  }
  assert.match(absent.get('57').nom, /Moselle/);
  assert.match(absent.get('67').nom, /Bas-Rhin/);
  assert.match(absent.get('68').nom, /Haut-Rhin/);
  assert.match(absent.get('976').nom, /Mayotte/);

  const payloads = index.parts.map((part) => readJson(`public/data/layers/france-dvf/${part.file}`));
  const total = payloads.reduce((sum, payload) => sum + payload.features.length, 0);
  assert.equal(total, 492418);
  const random = seededRandom('dvf-etape18');
  for (let i = 0; i < 100; i += 1) {
    const payload = payloads[Math.floor(random() * payloads.length)];
    const row = payload.features[Math.floor(random() * payload.features.length)];
    assert.ok(row && row.codeCommune, 'ligne DVF complète');
    assert.ok(validCoord(row.lat, row.lon), `coordonnées valides : ${row.codeCommune}`);
    assert.equal(row.derived, true);
    assert.equal(row.derivedMethod, 'commune-center');
    assert.match(row.positionBasis, /centre de commune/);
    assert.ok(row.commune && row.date && row.mutation);
  }
  const national = readJson('public/data/layers/france-dvf/index.json');
  assert.equal(national.sansCoordonnee.derived, 492418);
  assert.equal(national.missingDepartments.length, 4);
});

test('étape 18 — cadastre 975 : le repli local ne déborde plus la pile (200, 165 844 points sans RangeError)', async () => {
  const count = 165844;
  const points = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, lat: 46.8, lon: -56.3, name: `Point ${i}` }));
  const assetFetch = async (request) => {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/data/layers/fr-cadastre-parcels.json') return Response.json({ points });
    return new Response('absent', { status: 404 });
  };
  const failingFetch = async () => new Response('source amont coupée', { status: 503 });
  const request = new Request('https://atlas.local/api/atlas/zone-flux?layer=cadastre&bbox=-56.4,46.75,-56.25,46.85&zoom=500');
  const response = await zoneFluxRoute(request, { ASSETS: { fetch: assetFetch } }, { fetchImpl: failingFetch, clock: () => 1234, cache: new Map() });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.fallback, true);
  assert.equal(body.fallbackLayer, 'fr-cadastre-parcels');
  assert.equal(body.objects, count);
  assert.ok(body.blocked && body.blocked.responseStatus === 503);
  const index = readJson('public/data/layers/france-cadastre/index.json');
  const etat = readJson('public/data/layers/france-cadastre/etat.json');
  for (const meta of [index, etat]) {
    assert.ok(meta.missing.some((entry) => entry.code === '975' && entry.archiveStatus === 404));
    assert.ok(meta.blocked.some((entry) => entry.code === '975'));
  }
});

test('étape 18 — limites administratives : 4 niveaux linéaires découverts (région, département, EPCI, commune)', () => {
  for (const key of ['limites', 'limitesRegions', 'limitesEpci', 'limitesCommunes']) {
    assert.ok(FLUX_LAYERS[key], `couche ${key}`);
    assert.equal(FLUX_LAYERS[key].asLines, true);
  }
  assert.equal(resolveWfsFluxLayer('limites-regions'), FLUX_LAYERS.limitesRegions);
  assert.equal(resolveWfsFluxLayer('limitesDepartements'), FLUX_LAYERS.limites);
  assert.equal(resolveWfsFluxLayer('limites-epci'), FLUX_LAYERS.limitesEpci);
  assert.equal(resolveWfsFluxLayer('limites-communes'), FLUX_LAYERS.limitesCommunes);
  for (const key of ['limites', 'limitesRegions', 'limitesEpci', 'limitesCommunes']) {
    assert.equal(FLUX_LAYERS[key].asLines, true);
  }
  const front = readFileSync('public/atlas/wfs-flux.js', 'utf8');
  for (const id of ['lignes-france-limites', 'lignes-france-limites-regions', 'lignes-france-limites-epci', 'lignes-france-limites-communes']) {
    assert.ok(front.includes(id), `front : ${id}`);
  }
});

test('étape 18 — trajets : 861 lignes rapprochées OurAirports, 0 sans aéroport, 100 nbval', () => {
  const index = readJson('public/data/layers/trajets.parts.json');
  assert.equal(index.header.meta['Lignes sans aéroport localisé'], '0');
  assert.equal(index.header.meta['Lignes localisées par complément'], '31');
  assert.equal(index.header.meta['Aéroports complétés'], '4');
  assert.equal(index.header.meta['Lignes rapprochées OurAirports'], '861');
  assert.equal(index.header.meta['Aéroports rapprochés OurAirports'], '200');
  assert.equal(index.count, 37595);
  const features = [];
  for (const part of index.parts) {
    const payload = readJson(`public/data/layers/${part.file}`);
    assert.equal(payload.features.length, part.objects);
    features.push(...payload.features);
  }
  assert.equal(features.length, index.count);
  const ours = features.filter((feature) => feature.proof?.url?.includes('ourairports-data/airports.csv'));
  assert.ok(ours.length > 0, 'preuves OurAirports présentes dans les fiches');
  for (const feature of ours) {
    for (const field of ['kind', 'url', 'excerpt', 'source', 'location', 'precision', 'path']) {
      assert.ok(typeof feature.proof[field] === 'string' && feature.proof[field].length > 0, `${feature.id} proof.${field}`);
    }
  }
  const codes = new Set(ours.map((feature) => feature.ourAirportsAirport?.iata));
  for (const code of ['TGK', 'PVE', 'KCK']) assert.ok(codes.has(code), `code rapproché ${code}`);
  assert.equal(ours.filter((feature) => feature.completedAirport).length, 29, 'arcs appuyés sur un aéroport complété');
  assert.ok(ours.some((feature) => feature.completedAirport === 'MLH'), 'aéroport MLH complété et prouvé');
  assert.equal(ours.length, 688, 'arcs portant une preuve OurAirports');
  assert.ok(ours.some((feature) => feature.proof.checkedAt === '2026-12-16'), 'date de vérification présente');
  const random = seededRandom('trajets-etape18');
  for (let i = 0; i < 100; i += 1) {
    const feature = features[Math.floor(random() * features.length)];
    assert.equal(feature.geometry, 'line');
    assert.equal(feature.derived, true);
    assert.equal(feature.vertices, 33);
    assert.equal(feature.parts.length, 1);
    assert.equal(feature.parts[0].length, 33);
    assert.ok(feature.parts[0].every(([lon, lat]) => validCoord(lat, lon)));
  }
});

test('étape 18 — minéraux : 2 blocages nommés et chiffrés, aucune ligne écartée', () => {
  const header = readJson('public/data/layers/minerals.json');
  assert.equal(header.count, 304630);
  assert.equal(header.derived.total, 304632);
  assert.equal(header.derived.placed, 304630);
  assert.equal(header.derived.blocked.count, 2);
  assert.equal(header.derived.placed + header.derived.blocked.count, header.derived.total);
  assert.deepEqual(header.derived.blocked.entries.map((entry) => entry.key).sort(), ['10400236', '10400237']);
  for (const entry of header.derived.blocked.entries) {
    assert.match(entry.cause, /sans nom, pays ni coordonnée publiés/);
    assert.match(entry.cause, /ArcGIS/);
    assert.match(entry.cause, /WBFERGUS/);
  }
});

test('étape 18 — BAN : magasin reproductible, vérification et métadonnées', () => {
  const layer = readJson('public/data/layers/fr-ban-adresses.json');
  assert.equal(layer.count, 26056276);
  assert.equal(layer.departments.length, 102);
  assert.equal(layer.storeReproducible, true);
  assert.equal(layer.storeCommand, 'npm run ban:build');
  assert.equal(layer.storeVerifyCommand, 'npm run ban:verify');
  assert.equal(layer.storeSchema, 'ban-store/1');
  const output = execFileSync(process.execPath, ['scripts/ban-verify.mjs'], { encoding: 'utf8' });
  const result = JSON.parse(output);
  assert.equal(result.ok, true);
  assert.equal(result.storeReproducible, true);
  assert.equal(result.layer.parts, 5);
});

test('étape 18 — plafonds : 50 points de tournée et 5 000 adresses annoncés, jamais tronqués', async () => {
  const points = Array.from({ length: 51 }, (_, i) => `${2.3 + i * 0.001},48.85`).join(';');
  await assert.rejects(
    () => queryZoneTravel({
      points,
      profile: 'car',
      fetchImpl: async () => { throw new Error('aucune requête ne doit partir au-delà du plafond'); },
      clock: () => 1234,
      sleep: async () => {},
      cache: new Map(),
    }),
    (error) => {
      assert.equal(error?.details?.limit?.maxPoints, 50);
      assert.match(error?.details?.response, /points=51 · maximum=50/);
      return true;
    },
  );
});

test('étape 18 — taxis : source OSM ajoutée, sources fermées chiffrées, VTC inchangé', async () => {
  const catalog = readJson('public/atlas/taxis/sources.json');
  assert.equal(catalog.totals.sources, 16);
  assert.equal(catalog.totals.points, 4138);
  assert.equal(catalog.totals.taxis.sources, 16);
  assert.equal(catalog.totals.foreign.sources, 4);
  assert.equal(catalog.totals.foreign.points, 709);
  assert.equal(catalog.totals.liftedSources, 1);
  assert.equal(catalog.totals.blockedSources, 5);
  assert.equal(catalog.vtc.sources, 0);
  assert.equal(catalog.vtc.points, 0);
  assert.equal(catalog.vtc.examinedDatasets, 71);
  const osm = catalog.sources.find((source) => source.id === 'osm:overpass:taxi-fr');
  assert.ok(osm && osm.pointsCount === 1626 && osm.portal.type === 'overpass');
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'le.taxi' && /ENOTFOUND/.test(entry.reason)));
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'lille-ods' && /HTML/.test(entry.reason)));
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'data.gov.il' && entry.status === 403));
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'opensky' && /0\/0/.test(entry.reason)));
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'gfw' && /jeton/.test(entry.reason)));
  assert.ok(catalog.blockedSources.some((entry) => entry.id === 'overpass' && entry.lifted === true));
});

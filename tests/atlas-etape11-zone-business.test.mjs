import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

import {
  queryZoneFlux,
  resetZoneFluxCaches,
  ZoneFluxError,
} from '../src/layers/franceIgn/zoneFlux.js';
import {
  geocodeQuery,
  loadNafReferential,
  queryZoneTravel,
} from '../src/layers/franceIgn/zoneBusiness.js';
import {
  zoneFluxRoute,
  zoneReferentialsRoute,
  zoneTravelRoute,
  ZONE_TRAVEL_ROUTE,
  ZONE_REFERENTIALS_ROUTE,
} from '../scripts/atlas-zone-flux.mjs';

const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const htmlRes = (value, status = 200) => new Response(value, {
  status,
  headers: { 'Content-Type': 'text/html' },
});

function nafValues(count = 732) {
  const values = [
    { code: '99.99Z', libelle: 'Activité test' },
    { code: '88.88Z', libelle: 'Autre activité' },
    { code: '77.77Z', libelle: 'Troisième activité' },
  ];
  for (let i = values.length; i < count; i += 1) {
    values.push({ code: `X${String(i).padStart(3, '0')}`, libelle: `Activité test ${i}` });
  }
  return values.slice(0, count);
}

function capsXml(featureTypes, { countDefault = 7, href = 'https://data.geopf.fr/wfs' } = {}) {
  const types = featureTypes.map((ft) => `<FeatureType>
    <Name>${ft.name}</Name>
    <Title>${ft.title}</Title>
    <Abstract>${ft.abstract || ''}</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>
  </FeatureType>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${href}"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  ${types}
</wfs:WFS_Capabilities>`;
}

function communeCaps() {
  return capsXml([{
    name: 'SERVICE_TEST:commune_libre',
    title: 'Limites administratives mises a jour en continu - commune',
    abstract: 'Limites administratives mises a jour en continu (ADMIN EXPRESS) - commune ; édition 2026-12-15',
  }], { countDefault: 7, href: 'https://data.geopf.fr/wfs' });
}

function communeFeature({ code = '99999', name = 'Commune test', bounds = [0, 0, 3, 3], department = '99' } = {}) {
  const [w, s, e, n] = bounds;
  return {
    type: 'Feature',
    id: `commune.${code}`,
    geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    properties: { code_insee: code, nom_officiel: name, code_insee_du_departement: department },
  };
}

function makeClock() {
  const state = { now: 1_000_000 };
  return { state, clock: () => state.now, tick: (ms = 5) => { state.now += ms; } };
}

/* ---------- 1. zéro hardcode ---------- */
test('étape 11 — zéro hardcode : aucune URL de source ni code NAF ni champ INSEE en dur', () => {
  const business = readFileSync('src/layers/franceIgn/zoneBusiness.js', 'utf8');
  const zone = readFileSync('src/layers/franceIgn/zoneFlux.js', 'utf8');
  for (const forbidden of [
    'recherche-entreprises.api.gouv.fr',
    'api.insee.fr',
    'data.statistiques.developpement-durable.gouv.fr',
    'data.geopf.fr/geocodage',
    'data.geopf.fr/navigation',
    'PMUN',
    'POPREF_MEASURE',
    'tranche_effectif_salarie',
    'activite_principale',
    'code_naf',
  ]) {
    assert.ok(!business.includes(forbidden), `zoneBusiness.js ne contient pas ${forbidden}`);
  }
  assert.doesNotMatch(business, /\b\d{2}\.\d{2}[A-Z]\b/, 'aucun code NAF écrit en dur');
  assert.doesNotMatch(business, /COMM=eq|GEO=COM-|code_insee=eq/, 'aucun filtre de champ écrit en dur');
  for (const marker of [
    'dataservices',
    'openapi.json',
    'getcapabilities',
    'catalog/all',
    'datafiles',
    'recherche',
  ]) {
    assert.ok(business.includes(marker), `découverte présente : ${marker}`);
  }
  assert.match(business, /loadNafReferential|parseReferencePayload/, 'référentiel NAF lu à la source');
  assert.ok(zone.includes("'fr-entreprises'") && zone.includes("'fr-population-communes'") && zone.includes("'fr-permis-construire'"));
  assert.ok(!zone.includes('recherche-entreprises.api.gouv.fr'), 'aucune URL entreprises dans zoneFlux.js');
});

/* ---------- 2. Entreprises ---------- */
function entreprisesMock() {
  const { state, clock, tick } = makeClock();
  const requests = [];
  let nearPointCalls = 0;
  let nearPointFail = false;
  const openapi = {
    servers: [{ url: 'https://entreprises.exemple.test' }],
    paths: {
      '/near_point': {
        get: {
          parameters: [
            { name: 'lat', in: 'query', description: 'latitude', schema: { type: 'number' } },
            { name: 'long', in: 'query', description: 'longitude', schema: { type: 'number' } },
            { name: 'radius', in: 'query', description: 'Rayon de recherche en km entre 0.001 et 50 km', schema: { type: 'number' } },
            { name: 'activite_principale', in: 'query', description: 'Code NAF ou APE', schema: { type: 'string' } },
            { name: 'limite_matching_etablissements', in: 'query', description: 'Nombre maximum entre 1 et 100', schema: { type: 'integer' } },
            { name: 'page', in: 'query', description: 'Page demandée', schema: { type: 'integer' } },
            { name: 'per_page', in: 'query', description: 'Résultats par page, limité à 25', schema: { type: 'integer' } },
          ],
        },
      },
    },
  };
  const reference = { values: nafValues(732) };
  const nearPointBody = {
    results: [
      {
        nom_complet: 'Alpha Test',
        siren: '111111111',
        activite_principale: '99.99Z',
        annee_tranche_effectif_salarie: '2024',
        tranche_effectif_salarie: '11',
        matching_etablissements: [
          { siret: '11111111100011', etat_administratif: 'A', activite_principale: '99.99Z', annee_tranche_effectif_salarie: '2024', tranche_effectif_salarie: '11', latitude: 44.8401, longitude: 1.5002, adresse: '1 rue A' },
          { siret: '11111111100012', etat_administratif: 'F', activite_principale: '99.99Z', tranche_effectif_salarie: '11', latitude: 44.8401, longitude: 1.5002, adresse: '1 rue A' },
          { siret: '11111111100013', etat_administratif: 'A', activite_principale: '99.99Z', tranche_effectif_salarie: '12', latitude: 44.8401, longitude: 1.5002, adresse: '1 rue A' },
          { siret: '11111111100014', etat_administratif: 'A', activite_principale: '88.88Z', tranche_effectif_salarie: '11', latitude: 44.8401, longitude: 1.5002, adresse: '1 rue A' },
        ],
      },
      {
        nom_complet: 'Beta Sans Point',
        siren: '222222222',
        annee_tranche_effectif_salarie: '2025',
        tranche_effectif_salarie: '11',
        matching_etablissements: [
          { siret: '22222222200021', etat_administratif: 'A', activite_principale: '99.99Z', annee_tranche_effectif_salarie: '2025', tranche_effectif_salarie: '11', adresse: 'Rue sans point' },
        ],
      },
      {
        nom_complet: 'Gamma Hors Zone',
        siren: '333333333',
        matching_etablissements: [
          { siret: '33333333300031', etat_administratif: 'A', activite_principale: '99.99Z', tranche_effectif_salarie: '11', latitude: 44.8401, longitude: 10, adresse: 'Rue lointaine' },
        ],
      },
      {
        nom_complet: 'Delta Fermée',
        siren: '444444444',
        etat_administratif: 'F',
        matching_etablissements: [],
      },
    ],
    total_results: 4,
    page: 1,
    per_page: 25,
    total_pages: 1,
  };
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      const q = parsed.searchParams.get('q') || '';
      if (/recherche/i.test(q)) {
        return jsonRes({ data: [{ title: 'API Recherche d’Entreprises', base_api_url: 'https://entreprises.exemple.test' }] });
      }
      return jsonRes({ data: [] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Codes NAF INSEE',
          slug: 'codes-naf-insee',
          resources: [{ format: 'json', title: 'Référentiel NAF JSON', url: 'https://ref.exemple.test/naf.json' }],
        }],
      });
    }
    if (parsed.hostname === 'ref.exemple.test' && parsed.pathname === '/naf.json') return jsonRes(reference);
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/openapi.json') return jsonRes(openapi);
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/near_point') {
      nearPointCalls += 1;
      if (nearPointFail) return new Response('SIRENE coupée', { status: 503 });
      assert.ok(['99.99Z', '88.88Z'].includes(parsed.searchParams.get('activite_principale')));
      assert.equal(parsed.searchParams.get('limite_matching_etablissements'), '100');
      assert.equal(parsed.searchParams.get('per_page'), '25');
      assert.equal(parsed.searchParams.get('page'), '1');
      return jsonRes(nearPointBody);
    }
    return new Response('not found', { status: 404 });
  };
  return {
    fetchImpl,
    clock,
    requests,
    get nearPointCalls() { return nearPointCalls; },
    set nearPointFail(value) { nearPointFail = value; },
  };
}

test('étape 11 — Entreprises : endpoint/params/plafonds lus dans OpenAPI, référentiel NAF lu à la source, filtres NAF + effectif + actifs + bbox', async () => {
  resetZoneFluxCaches();
  const mock = entreprisesMock();
  const bbox = [1.5, 44.84, 1.5004, 44.8404];
  const cache = new Map();
  const base = {
    layerId: 'entreprises',
    bbox,
    zoom: 500,
    naf: '99.99Z',
    effectif: '11',
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache,
  };
  const result = await queryZoneFlux(base);
  assert.equal(result.layer, 'entreprises');
  assert.equal(result.object_id ?? result.layerId, 'fr-entreprises');
  assert.equal(result.geometryKind, 'point');
  assert.equal(result.complete, true);
  assert.equal(result.objects, 1, 'un seul établissement actif, filtré NAF+effectif, localisé dans la bbox');
  assert.equal(result.objectsRead, 4);
  assert.equal(result.matched, 4);
  assert.equal(result.unplaced, 1, 'établissement sans coordonnée compté, jamais posé à 0,0');
  assert.equal(result.excluded.inactive, 2);
  assert.equal(result.excluded.effectif, 1);
  assert.equal(result.excluded.naf, 1);
  assert.equal(result.excluded.outsideBbox, 1);
  assert.equal(result.pages, 1);
  assert.ok(result.bytes > 0);
  assert.ok(result.latencyMs >= 0);
  assert.equal(result.api.endpoint, 'https://entreprises.exemple.test/near_point');
  assert.ok(result.api.radiusKm > 0 && result.api.radiusKm <= 50);
  assert.equal(result.discovery.naf.count, 732);
  assert.match(result.discovery.naf.source.endpoint, /naf\.json$/);
  assert.deepEqual(result.discovery.service.openapi.paths, ['/near_point']);
  assert.deepEqual(result.filters.naf.codes, ['99.99Z']);
  assert.equal(result.filters.naf.labels['99.99Z'], 'Activité test');
  assert.deepEqual(result.filters.effectif.codes, ['11']);
  const feature = result.features[0];
  assert.equal(feature.geometry, 'point');
  assert.equal(feature.kind, 'business');
  assert.match(feature.title, /Alpha Test/);
  assert.equal(feature.properties.naf, '99.99Z');
  assert.equal(feature.properties.naf_label, 'Activité test');
  assert.equal(feature.properties.tranche_effectif, '11');
  assert.equal(feature.properties.etablissement_actif, true);
  assert.equal(feature.properties.adresse, '1 rue A');
  assert.ok(feature.lon >= bbox[0] && feature.lon <= bbox[2]);
  assert.ok(feature.lat >= bbox[1] && feature.lat <= bbox[3]);
  assert.ok(result.unplacedRecords.length === 1 && result.unplacedRecords[0].unplaced === true);
  assert.ok(result.blockages.some((b) => /sans coordonnées/i.test(b.reason)), 'blocage chiffré pour coordonnées absentes');
  const near = mock.requests.map((u) => new URL(u)).filter((u) => u.pathname === '/near_point');
  assert.equal(near.length, 1);
  assert.equal(near[0].searchParams.get('lat'), '44.8402');
  assert.equal(near[0].searchParams.get('long'), '1.5002');
  assert.equal(near[0].searchParams.get('activite_principale'), '99.99Z');
  assert.equal(near[0].searchParams.get('limite_matching_etablissements'), '100');
  assert.ok(Number(near[0].searchParams.get('radius')) > 0);

  const cached = await queryZoneFlux(base);
  assert.equal(cached.cached, true);
  assert.equal(mock.nearPointCalls, 1, 'cache court : aucun nouvel appel');
  const otherFilters = await queryZoneFlux({ ...base, cache: new Map(), naf: '88.88Z' });
  assert.equal(otherFilters.cached, false);
  assert.equal(mock.nearPointCalls, 2, 'la clé de cache inclut les filtres NAF');
  assert.deepEqual(otherFilters.filters.naf.codes, ['88.88Z']);

  await assert.rejects(
    () => queryZoneFlux({ ...base, cache: new Map(), naf: '00.00Z' }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.details.reason, /référentiel/i);
      assert.match(error.details.response, /00\.00Z/);
      for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
        assert.ok(field in error.details, `blocage.${field}`);
      }
      return true;
    },
  );
  await assert.rejects(
    () => queryZoneFlux({ ...base, cache: new Map(), bbox: [-10, 40, 10, 50] }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.details.reason, /Zone trop grande/);
      assert.equal(error.details.limit.maxRadiusKm, 50);
      assert.ok(error.details.limit.requiredRadiusKm > 50);
      assert.ok(error.details.bytes === 0 && error.details.pages === 0);
      return true;
    },
  );
  await assert.rejects(
    () => queryZoneFlux({ ...base, cache: new Map(), maxObjects: 1 }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /plafond/i);
      assert.deepEqual(error.details.limit, { maxObjects: 1 });
      assert.equal(error.details.matched, 4);
      assert.equal(error.details.pages, 1);
      assert.ok(error.details.bytes > 0);
      return true;
    },
  );
});

/* ---------- 3. Population ---------- */
function populationMock() {
  const { clock, tick } = makeClock();
  const requests = [];
  let mode = 'ok';
  const reference = {
    observations: [
      { dimensions: { TERRITOIRE: '2030-COM-99999', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: { OBS_VALUE_NIVEAU: { value: 1234 } } },
      { dimensions: { TERRITOIRE: '2030-COM-99999', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_TOT' }, measures: { OBS_VALUE_NIVEAU: { value: 1300 } } },
      { dimensions: { TERRITOIRE: '2030-DEP-99', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: { OBS_VALUE_NIVEAU: { value: 56000 } } },
    ],
  };
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Melodi', base_api_url: 'https://melodi.exemple.test' }] });
    }
    if (parsed.hostname === 'melodi.exemple.test' && parsed.pathname === '/catalog/all') {
      return jsonRes([
        {
          identifier: 'DS_ESTIMATION_POPULATION',
          title: [{ content: 'Estimations localisées de population - séries longues', lang: 'fr' }],
          abstract: [{ content: 'Séries longues de population', lang: 'fr' }],
          product: [{ id: 'DS_ESTIMATION_POPULATION_CSV_FR' }],
        },
        {
          identifier: 'DS_POP_TEST',
          title: [{ content: 'Populations de référence', lang: 'fr' }],
          abstract: [{ content: 'Population municipale, population comptée à part et population totale pour les communes', lang: 'fr' }],
          product: [{ id: 'DS_POP_TEST_2023_CSV_FR' }, { id: 'DS_POP_TEST_2024_CSV_FR' }],
        },
      ]);
    }
    if (parsed.hostname === 'melodi.exemple.test' && parsed.pathname === '/data/DS_POP_TEST') {
      if (!parsed.searchParams.has('TERRITOIRE')) return jsonRes({ observations: reference.observations });
      if (mode === 'fail') return new Response('Melodi indisponible', { status: 503 });
      if (mode === 'missingField') {
        return jsonRes({ observations: [{ dimensions: { TERRITOIRE: 'COM-99999', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: {} }] });
      }
      if (parsed.searchParams.get('TERRITOIRE') === 'COM-99999') {
        return jsonRes({
          observations: [
            { dimensions: { TERRITOIRE: 'COM-99999', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: { OBS_VALUE_NIVEAU: { value: 1234 } } },
            { dimensions: { TERRITOIRE: 'COM-99999', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_TOT' }, measures: { OBS_VALUE_NIVEAU: { value: 1300 } } },
          ],
        });
      }
      return jsonRes({ observations: [] });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return new Response(communeCaps(), { headers: { 'Content-Type': 'application/xml' } });
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [communeFeature()] });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, clock, requests, setMode: (value) => { mode = value; } };
}

test('étape 11 — Population : Melodi découvert/catalogue, millésime le plus récent, dimensions lues, jointure par code INSEE commune', async () => {
  resetZoneFluxCaches();
  const mock = populationMock();
  const result = await queryZoneFlux({
    layerId: 'population',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache: new Map(),
  });
  assert.equal(result.layer, 'population');
  assert.equal(result.geometryKind, 'point');
  assert.equal(result.complete, true);
  assert.equal(result.objects, 1);
  assert.equal(result.matched, 1);
  assert.equal(result.pages, 1);
  assert.equal(result.unplaced, 0);
  assert.ok(result.bytes > 0);
  assert.equal(result.dataset, 'DS_POP_TEST');
  assert.equal(result.millesime, 2024, 'millésime le plus récent publié dans le produit');
  assert.equal(result.populationMeasure, 'POP_MUN', 'mesure de population choisie depuis les dimensions');
  assert.equal(result.geoMode, 'COM');
  assert.deepEqual(result.communes, [{ code: '99999', name: 'Commune test', department: '99' }]);
  const melodi = mock.requests.map((u) => new URL(u)).filter((u) => u.hostname === 'melodi.exemple.test');
  const dataRequest = melodi.find((u) => u.pathname === '/data/DS_POP_TEST' && u.searchParams.has('TERRITOIRE'));
  assert.ok(dataRequest, 'requête Melodi ciblée par commune');
  assert.equal(dataRequest.searchParams.get('TERRITOIRE'), 'COM-99999');
  assert.equal(dataRequest.searchParams.get('PERIODE'), '2024');
  assert.equal(dataRequest.searchParams.get('INDICATEUR'), 'POP_MUN');
  assert.equal(dataRequest.searchParams.get('maxResult'), '10');
  assert.ok(melodi.some((u) => u.pathname === '/catalog/all'), 'catalogue Melodi lu');
  const feature = result.features[0];
  assert.equal(feature.geometry, 'point');
  assert.equal(feature.kind, 'commune-population');
  assert.equal(feature.lat, 1.5);
  assert.equal(feature.lon, 1.5);
  assert.equal(feature.properties.code_insee, '99999');
  assert.equal(feature.properties.nom, 'Commune test');
  assert.equal(feature.properties.population, 1234);
  assert.equal(feature.properties.population_municipale, 1234);
  assert.equal(feature.properties.millesime, 2024);
  assert.deepEqual(feature.properties.mesures, { POP_MUN: 1234, POP_TOT: 1300 });
  assert.match(feature.title, /1234 habitants/);
  assert.ok(!mock.requests.some((u) => /DS_ESTIMATION_POPULATION/.test(u)), 'jeu de séries longues écarté');

  resetZoneFluxCaches();
  mock.setMode('missingField');
  const missing = await queryZoneFlux({
    layerId: 'population',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache: new Map(),
  });
  assert.equal(missing.objects, 0);
  assert.equal(missing.empty, true);
  assert.equal(missing.complete, true);
  assert.equal(missing.missingCommunes.length, 1);
  assert.equal(missing.missingCommunes[0].code, '99999');
  assert.ok(missing.blockages.some((b) => /Population absente/.test(b.reason) && b.pages === 1 && b.bytes > 0));
  assert.ok(missing.blockages.some((b) => /Zone vide/.test(b.reason)));

  resetZoneFluxCaches();
  mock.setMode('fail');
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'population', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map() }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.equal(error.details.responseStatus, 503);
      assert.match(error.details.request, /melodi\.exemple\.test\/data\/DS_POP_TEST/);
      assert.ok(error.details.bytes > 0 && error.details.pages >= 1);
      for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
        assert.ok(field in error.details, `blocage.${field}`);
      }
      return true;
    },
  );
});

/* ---------- 4. Permis ---------- */
function permisMock() {
  const { clock, tick } = makeClock();
  const requests = [];
  let metadataMode = 'ok';
  let geocodeFail = false;
  let geocodeCalls = 0;
  const meta = {
    rid: 'rid1',
    title: "Liste des autorisations d'urbanisme créant des logements",
    millesime: '2026-11',
    rows: 2,
    columns: ['COMM', 'TYPE_DAU', 'NUM_DAU', 'DENOM_DEM', 'DATE_REELLE_AUTORISATION', 'ADR_NUM_TER', 'ADR_LIBVOIE_TER', 'ADR_LOCALITE_TER', 'ADR_CODPOST_TER', 'NB_LGT_TOT_CREES'],
  };
  const rows = [
    { COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'A1', DENOM_DEM: 'SCI Test', DATE_REELLE_AUTORISATION: '2026-01-01', ADR_NUM_TER: '1', ADR_LIBVOIE_TER: 'Rue A', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999', NB_LGT_TOT_CREES: 2 },
    { COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'A2', DENOM_DEM: null, DATE_REELLE_AUTORISATION: '2026-02-01', ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LOCALITE_TER: '', ADR_CODPOST_TER: '', NB_LGT_TOT_CREES: 1 },
  ];
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      if (/geocodage/i.test(parsed.searchParams.get('q') || '')) {
        return jsonRes({ data: [{ title: 'API Géoplateforme - Géocodage', base_api_url: 'https://geo.exemple.test/geocodage' }] });
      }
      return jsonRes({ data: [] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Liste des permis de construire et autres autorisations d’urbanisme',
          organization: { name: 'Service des données et études statistiques (SDES)' },
          resources: [{ format: 'csv', title: "Liste des autorisations d'urbanisme créant des logements", url: 'https://dido.exemple.test/dido/api/v1/datafiles/rid1/csv' }],
        }],
      });
    }
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname === '/dido/api/v1/datafiles/rid1') {
      return jsonRes(metadataMode === 'noComm' ? { ...meta, columns: ['TYPE_DAU', 'NUM_DAU'] } : meta);
    }
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname === '/dido/api/v1/datafiles/rid1/rows') {
      assert.equal(parsed.searchParams.get('millesime'), '2026-11');
      assert.equal(parsed.searchParams.get('page'), '1');
      assert.equal(parsed.searchParams.get('pageSize'), '100');
      assert.equal(parsed.searchParams.get('COMM'), 'eq:99999');
      assert.equal(parsed.searchParams.has('columns'), false, 'pas de téléchargement global ni de liste figée');
      return jsonRes({ total: rows.length, page: 1, pageSize: 100, data: rows, nextPage: null });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/getcapabilities') {
      return jsonRes({
        operations: [{
          id: 'search',
          url: '/search?',
          parameters: [
            { name: 'q', in: 'query', description: 'chaîne décrivant la localisation' },
            { name: 'limit', in: 'query', description: 'nombre maximum de candidats' },
          ],
        }],
      });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/search') {
      geocodeCalls += 1;
      if (geocodeFail) return new Response('Géocodage indisponible', { status: 503 });
      assert.equal(parsed.searchParams.get('q'), '1 Rue A Commune test 99999');
      return jsonRes({
        features: [{
          geometry: { type: 'Point', coordinates: [1.5, 1.5] },
          properties: { label: '1 Rue A 99999 Commune test', score: 0.91, citycode: '99999', postcode: '99999' },
        }],
      });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return new Response(communeCaps(), { headers: { 'Content-Type': 'application/xml' } });
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [communeFeature()] });
    }
    return new Response('not found', { status: 404 });
  };
  return {
    fetchImpl,
    clock,
    requests,
    setMetadataMode: (value) => { metadataMode = value; },
    setGeocodeFail: (value) => { geocodeFail = value; },
    setExtraAddress: (value) => {
      const exists = rows.length > 2;
      if (value && !exists) rows.push({ COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'A3', DENOM_DEM: 'SCI Test 2', DATE_REELLE_AUTORISATION: '2026-03-01', ADR_NUM_TER: '2', ADR_LIBVOIE_TER: 'Rue B', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999', NB_LGT_TOT_CREES: 1 });
      if (!value && exists) rows.length = 2;
    },
    get geocodeCalls() { return geocodeCalls; },
  };
}

test('étape 11 — Permis : dataset SDES + métadonnées DiDo découverts, lignes ciblées par commune, adresses géocodées, preuve de source', async () => {
  resetZoneFluxCaches();
  const mock = permisMock();
  const result = await queryZoneFlux({
    layerId: 'permis',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache: new Map(),
  });
  assert.equal(result.layer, 'permis');
  assert.equal(result.layerId, 'fr-permis-construire');
  assert.equal(result.geometryKind, 'point');
  assert.equal(result.complete, true);
  assert.equal(result.objects, 1);
  assert.equal(result.objectsRead, 2);
  assert.equal(result.matched, 2);
  assert.equal(result.unplaced, 1);
  assert.equal(result.pages, 1, 'une seule page de lignes DiDo');
  assert.ok(result.bytes > 0 && result.latencyMs >= 0);
  assert.equal(result.millesime, '2026-11');
  assert.match(result.dataset, /permis de construire/i);
  assert.match(result.source.endpoint, /\/csv$/);
  assert.equal(result.resources[0].rid, 'rid1');
  assert.equal(result.resources[0].millesime, '2026-11');
  assert.match(result.discovery.range.dataset.request, /datasets/);
  assert.equal(result.discovery.range.metadata[0].rid, 'rid1');
  assert.ok(result.discovery.geo.capabilities.operations.includes('search'));
  assert.equal(result.excluded.missingAddress, 1);
  assert.equal(result.excluded.missingGeocode, 0);
  assert.equal(result.excluded.outsideBbox, 0);
  assert.equal(result.geocoding.requests, 1);
  assert.equal(mock.geocodeCalls, 1);
  const feature = result.features[0];
  assert.equal(feature.geometry, 'point');
  assert.equal(feature.kind, 'permit');
  assert.equal(feature.lat, 1.5);
  assert.equal(feature.lon, 1.5);
  assert.match(feature.title, /PC A1/);
  assert.equal(feature.properties.commune_insee, '99999');
  assert.equal(feature.properties.commune_nom, 'Commune test');
  assert.equal(feature.properties.type_autorisation, 'PC');
  assert.equal(feature.properties.numero_dossier, 'A1');
  assert.equal(feature.properties.demandeur, 'SCI Test');
  assert.equal(feature.properties.adresse, '1 Rue A Commune test 99999');
  assert.equal(feature.properties.adresse_geocodee, '1 Rue A 99999 Commune test');
  assert.equal(feature.properties.millesime, '2026-11');
  assert.equal(feature.properties.NB_LGT_TOT_CREES, 2);
  assert.equal(result.unplacedRecords.length, 1);
  assert.equal(result.unplacedRecords[0].unplaced, true);
  assert.match(result.unplacedRecords[0].title, /adresse absente/);
  assert.ok(result.blockages.some((b) => /Permis non localisés/.test(b.reason) && /adresses_absentes=1/.test(b.response)));
  const didoRows = mock.requests.map((u) => new URL(u)).filter((u) => u.hostname === 'dido.exemple.test');
  assert.equal(didoRows.filter((u) => u.pathname.endsWith('/rows')).length, 1, 'repli /rows si /csv échoue');
  const csvRequests = didoRows.filter((u) => u.pathname.endsWith('/csv'));
  assert.equal(csvRequests.length, 1, 'lecture CSV ciblée par commune');
  assert.equal(csvRequests[0].searchParams.get('millesime'), '2026-11');
  assert.equal(csvRequests[0].searchParams.get('COMM'), 'eq:99999');

  resetZoneFluxCaches();
  mock.setMetadataMode('noComm');
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map() }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.details.response, /Champ commune absent/);
      assert.ok(error.details.bytes > 0);
      return true;
    },
  );

  resetZoneFluxCaches();
  mock.setMetadataMode('ok');
  mock.setGeocodeFail(true);
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map() }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /Géocodage en échec/);
      assert.equal(error.details.responseStatus, 503);
      assert.match(error.details.request, /geo\.exemple\.test\/geocodage\/search/);
      assert.ok(error.details.bytes > 0);
      return true;
    },
  );

  resetZoneFluxCaches();
  mock.setGeocodeFail(false);
  mock.setExtraAddress(true);
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map(), maxGeocode: 1 }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /plafond technique de géocodage/i);
      assert.deepEqual(error.details.limit, { maxGeocode: 1 });
      assert.equal(error.details.objectsRead, 3);
      assert.match(error.details.response, /adresses_uniques=2/);
      assert.match(error.details.response, /autorisations=3/);
      assert.equal(error.details.pages, 1);
      assert.ok(error.details.bytes > 0);
      return true;
    },
  );
  mock.setExtraAddress(false);
});

/* ---------- 5. Référentiel NAF, géocodage, itinéraire, matrice ---------- */
function travelMock() {
  const { clock, tick } = makeClock();
  const requests = [];
  let routeCalls = 0;
  let geocodeCalls = 0;
  let routeFail = false;
  let geocodeFail = false;
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      const q = parsed.searchParams.get('q') || '';
      if (/geocodage/i.test(q)) {
        return jsonRes({ data: [{ title: 'API Géoplateforme - Géocodage', base_api_url: 'https://geo.exemple.test/geocodage' }] });
      }
      if (/itineraire/i.test(q)) {
        return jsonRes({
          data: [
            { title: 'Itinéraires cyclables secondaires', base_api_url: 'https://velo.exemple.test' },
            {
              title: 'API Géoplateforme - Calcul d’itinéraire',
              base_api_url: 'https://nav.exemple.test/navigation',
              business_documentation_url: 'https://docs.exemple.test/nav',
            },
          ],
        });
      }
      return jsonRes({ data: [] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Codes NAF INSEE',
          resources: [{ format: 'json', title: 'NAF', url: 'https://ref.exemple.test/naf.json' }],
        }],
      });
    }
    if (parsed.hostname === 'ref.exemple.test' && parsed.pathname === '/naf.json') {
      return jsonRes({ values: nafValues(732) });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/getcapabilities') {
      return jsonRes({
        operations: [{
          id: 'search',
          url: '/search?',
          parameters: [{ name: 'q' }, { name: 'limit' }],
        }],
      });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/search') {
      geocodeCalls += 1;
      if (geocodeFail) return new Response('Géocodage coupé', { status: 503 });
      const query = parsed.searchParams.get('q') || '';
      return jsonRes({
        features: [{
          geometry: { type: 'Point', coordinates: [2.35, 48.85] },
          properties: { label: `${query} 75001 Paris`, score: 0.9, citycode: '75056' },
        }],
      });
    }
    if (parsed.hostname === 'docs.exemple.test' && parsed.pathname === '/nav') {
      return htmlRes('<html><body><a href="/navigation/itineraire">Itinéraire</a></body></html>');
    }
    if (parsed.hostname === 'nav.exemple.test' && parsed.pathname === '/navigation/getcapabilities') {
      return jsonRes({
        operations: [{ id: 'route', description: 'calcul d’itinéraire', url: '/route?' }],
        resources: [{
          id: 'test-engine',
          availableOperations: [{
            id: 'route',
            availableParameters: [{ id: 'profile', values: ['car', 'pedestrian'], defaultValue: 'car' }],
          }],
        }],
      });
    }
    if (parsed.hostname === 'nav.exemple.test' && parsed.pathname === '/navigation/itineraire') {
      routeCalls += 1;
      if (routeFail) return new Response('Itinéraire coupé', { status: 503 });
      assert.equal(parsed.searchParams.get('resource'), 'test-engine');
      assert.equal(parsed.searchParams.get('profile'), 'car');
      assert.ok(parsed.searchParams.get('start'));
      assert.ok(parsed.searchParams.get('end'));
      return jsonRes({
        resource: 'test-engine',
        distance: 1234.5,
        duration: 321,
        distanceUnit: 'meter',
        timeUnit: 'second',
        geometry: { type: 'LineString', coordinates: [[2.35, 48.85], [2.36, 48.86]] },
        profile: 'car',
        optimization: 'fastest',
        crs: 'EPSG:4326',
      });
    }
    return new Response('not found', { status: 404 });
  };
  return {
    fetchImpl,
    clock,
    requests,
    get routeCalls() { return routeCalls; },
    get geocodeCalls() { return geocodeCalls; },
    setRouteFail: (value) => { routeFail = value; },
    setGeocodeFail: (value) => { geocodeFail = value; },
  };
}

test('étape 11 — référentiel NAF : toutes les sources en échec → blocage nommé et chiffré', async () => {
  resetZoneFluxCaches();
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Codes NAF INSEE',
          slug: 'codes-naf-insee',
          resources: [
            { format: 'csv', title: 'Codes NAF INSEE', url: 'https://dead.exemple.test/naf.csv' },
            { format: 'json', title: 'Codes NAF INSEE', url: 'https://dead.exemple.test/naf.json' },
          ],
        }],
      });
    }
    if (parsed.hostname === 'dead.exemple.test') return new Response('mort', { status: 404 });
    return new Response('not found', { status: 404 });
  };
  await assert.rejects(
    () => loadNafReferential({ fetchImpl, clock: () => 1000, forceRefresh: true }),
    (error) => {
      assert.equal(error.message, 'Référentiel NAF introuvable');
      assert.equal(error.details.reason, 'Référentiel NAF introuvable');
      assert.ok(error.details.bytes > 0);
      assert.ok(error.details.latencyMs >= 0);
      assert.match(error.details.response, /dead\.exemple\.test\/naf\.csv/);
      assert.match(error.details.response, /404/);
      assert.ok(Array.isArray(error.details.blockages) && error.details.blockages.length >= 2);
      assert.ok(error.details.blockages.every((b) => b.source && b.reason));
      return true;
    },
  );
});

test('étape 11 — référentiel NAF, géocodage, itinéraire et matrice découverts dynamiquement', async () => {
  resetZoneFluxCaches();
  const mock = travelMock();
  const reference = await loadNafReferential({ fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(reference.count, 732);
  assert.equal(reference.byCode.get('99.99Z'), 'Activité test');
  assert.match(reference.request, /ref\.exemple\.test\/naf\.json$/);
  assert.equal(reference.cached, false);
  const referenceCached = await loadNafReferential({ fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(referenceCached.cached, true);

  const geo = await geocodeQuery('1 Rue Test', { fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(geo.ok, true);
  assert.equal(geo.lon, 2.35);
  assert.equal(geo.lat, 48.85);
  assert.match(geo.label, /1 Rue Test/);
  assert.equal(geo.pages, 1);
  assert.ok(geo.bytes > 0);
  assert.match(geo.source.endpoint, /geo\.exemple\.test\/geocodage\/search/);
  const geoCached = await geocodeQuery('1 Rue Test', { fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(geoCached.cached, true);
  assert.equal(mock.geocodeCalls, 1, 'cache géocodage court sans nouvel appel');

  const route = await queryZoneTravel({ from: '2.35,48.85', to: '2.36,48.86', profile: 'car', fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(route.ok, true);
  assert.equal(route.mode, 'route');
  assert.equal(route.distance, 1234.5);
  assert.equal(route.duration, 321);
  assert.equal(route.distanceUnit, 'meter');
  assert.equal(route.timeUnit, 'second');
  assert.equal(route.geometry.type, 'LineString');
  assert.equal(route.geometry.coordinates.length, 2);
  assert.equal(route.pages, 1);
  assert.ok(route.bytes > 0);
  assert.match(route.source.endpoint, /nav\.exemple\.test\/navigation\/itineraire/);
  assert.equal(route.discovery.capabilities.resources[0], 'test-engine');
  assert.equal(route.resource, 'test-engine');
  assert.equal(route.profile, 'car');
  const docRequest = mock.requests.find((u) => u.includes('docs.exemple.test'));
  assert.ok(docRequest, 'documentation lue pour découvrir le chemin réel de l’opération');
  const routeCallsBefore = mock.routeCalls;
  const routeCached = await queryZoneTravel({ from: '2.35,48.85', to: '2.36,48.86', profile: 'car', fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(routeCached.cached, true);
  assert.equal(mock.routeCalls, routeCallsBefore, 'cache itinéraire court');

  const addressRoute = await queryZoneTravel({ from: '1 Rue Test', to: '2 Rue Test', profile: 'car', fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(addressRoute.ok, true);
  assert.equal(addressRoute.geocoding.requests, 2);
  assert.equal(addressRoute.pages, 3, '1 itinéraire + 2 géocodages');
  assert.match(addressRoute.origin.label, /1 Rue Test/);
  assert.match(addressRoute.destination.label, /2 Rue Test/);

  const routeCallsBeforeMatrix = mock.routeCalls;
  const matrix = await queryZoneTravel({ points: '2.35,48.85;2.36,48.86', profile: 'car', fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(matrix.ok, true);
  assert.equal(matrix.mode, 'matrix');
  assert.equal(matrix.pairs, 2);
  assert.equal(matrix.routeCalls, 2);
  assert.equal(matrix.pages, 2);
  assert.deepEqual(matrix.matrix.distances, [[0, 1234.5], [1234.5, 0]]);
  assert.deepEqual(matrix.matrix.durations, [[0, 321], [321, 0]]);
  assert.equal(matrix.distanceUnit, 'meter');
  assert.equal(matrix.timeUnit, 'second');
  assert.equal(mock.routeCalls, routeCallsBeforeMatrix + 2);

  await assert.rejects(
    () => queryZoneTravel({ points: '2.35,48.85;2.36,48.86;2.37,48.87', maxPoints: 2, fetchImpl: mock.fetchImpl, clock: mock.clock }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /plafond technique de matrice/i);
      assert.deepEqual(error.details.limit, { maxPoints: 2 });
      return true;
    },
  );

  mock.setRouteFail(true);
  await assert.rejects(
    () => queryZoneTravel({ from: '2.40,48.90', to: '2.41,48.91', fetchImpl: mock.fetchImpl, clock: mock.clock }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /Itinéraire en échec/);
      assert.equal(error.details.responseStatus, 503);
      assert.match(error.details.request, /nav\.exemple\.test\/navigation\/itineraire/);
      assert.ok(error.details.bytes > 0 && error.details.latencyMs >= 0 && error.details.pages === 1);
      for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
        assert.ok(field in error.details, `blocage.${field}`);
      }
      return true;
    },
  );
  mock.setRouteFail(false);
  mock.setGeocodeFail(true);
  await assert.rejects(
    () => queryZoneTravel({ from: 'Adresse inconnue A', to: 'Adresse inconnue B', fetchImpl: mock.fetchImpl, clock: mock.clock }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /Géocodage en échec/);
      assert.equal(error.details.responseStatus, 503);
      return true;
    },
  );
});

/* ---------- 6. Routes HTTP, repli local, Worker/atlas-http ---------- */
test('étape 11 — routes /api/atlas/zone-flux (filtres, repli local), zone-travel, zone-referentials et allowlists', async () => {
  resetZoneFluxCaches();
  const mock = entreprisesMock();
  const cache = new Map();
  const request = new Request('https://atlas.local/api/atlas/zone-flux?layer=entreprises&bbox=1.5,44.84,1.5004,44.8404&zoom=500&naf=99.99Z&effectif=11');
  const first = await zoneFluxRoute(request, {}, { fetchImpl: mock.fetchImpl, clock: mock.clock, cache });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'public, max-age=60');
  assert.equal(first.headers.get('x-zone-flux-cache'), 'miss');
  const body = await first.json();
  assert.equal(body.layer, 'entreprises');
  assert.equal(body.layerId, 'fr-entreprises');
  assert.equal(body.objects, 1);
  assert.deepEqual(body.filters.naf.codes, ['99.99Z']);
  assert.deepEqual(body.filters.effectif.codes, ['11']);
  const second = await zoneFluxRoute(request, {}, { fetchImpl: mock.fetchImpl, clock: mock.clock, cache });
  assert.equal(second.headers.get('x-zone-flux-cache'), 'hit');

  const assetFetch = async (req) => {
    if (new URL(req.url).pathname === '/data/layers/fr-entreprises.json') {
      return jsonRes({
        id: 'fr-entreprises',
        points: [{ id: 'repli-1', title: 'Établissement local', lat: 44.8401, lon: 1.5002, properties: { naf: '99.99Z' } }],
      });
    }
    return new Response('', { status: 404 });
  };
  mock.nearPointFail = true;
  const fallbackResponse = await zoneFluxRoute(
    new Request('https://atlas.local/api/atlas/zone-flux?layer=entreprises&bbox=1.5,44.84,1.5004,44.8404&zoom=500&naf=99.99Z&effectif=11'),
    { ASSETS: { fetch: assetFetch } },
    { fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map() },
  );
  assert.equal(fallbackResponse.status, 200);
  assert.equal(fallbackResponse.headers.get('cache-control'), 'no-store');
  const fallback = await fallbackResponse.json();
  assert.equal(fallback.ok, true);
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.fallbackLayer, 'fr-entreprises');
  assert.equal(fallback.features.length, 1);
  for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
    assert.ok(field in fallback.blocked, `repli.blocked.${field}`);
  }
  assert.equal(fallback.blocked.responseStatus, 503);
  assert.ok(fallback.blocked.bytes >= 0);

  const referentials = await zoneReferentialsRoute(
    new Request('https://atlas.local/api/atlas/zone-referentials?name=naf'),
    {},
    { fetchImpl: mock.fetchImpl, clock: mock.clock },
  );
  assert.equal(referentials.status, 200);
  const refBody = await referentials.json();
  assert.equal(refBody.ok, true);
  assert.equal(refBody.count, 732);
  assert.deepEqual(refBody.categories.slice(0, 3).map((c) => c.code), ['99.99Z', '88.88Z', '77.77Z']);

  const travelMockInstance = travelMock();
  const travelOk = await zoneTravelRoute(
    new Request('https://atlas.local/api/atlas/zone-travel?from=2.35,48.85&to=2.36,48.86&profile=car'),
    {},
    { fetchImpl: travelMockInstance.fetchImpl, clock: travelMockInstance.clock, cache: new Map() },
  );
  assert.equal(travelOk.status, 200);
  assert.equal(travelOk.headers.get('x-zone-travel-cache'), 'miss');
  const travelBody = await travelOk.json();
  assert.equal(travelBody.ok, true);
  assert.equal(travelBody.mode, 'route');
  assert.equal(travelBody.distance, 1234.5);
  const travelHit = await zoneTravelRoute(
    new Request('https://atlas.local/api/atlas/zone-travel?from=2.35,48.85&to=2.36,48.86&profile=car'),
    {},
    { fetchImpl: travelMockInstance.fetchImpl, clock: travelMockInstance.clock, cache: new Map() },
  );
  assert.equal(travelHit.headers.get('x-zone-travel-cache'), 'hit');

  const geocodeRoute = await zoneTravelRoute(
    new Request('https://atlas.local/api/atlas/zone-travel?q=1%20Rue%20Test'),
    {},
    { fetchImpl: travelMockInstance.fetchImpl, clock: travelMockInstance.clock },
  );
  assert.equal(geocodeRoute.status, 200);
  const geocodeBody = await geocodeRoute.json();
  assert.equal(geocodeBody.ok, true);
  assert.equal(geocodeBody.lon, 2.35);

  const matrixRoute = await zoneTravelRoute(
    new Request('https://atlas.local/api/atlas/zone-travel?points=2.40,48.90;2.41,48.91&profile=car'),
    {},
    { fetchImpl: travelMockInstance.fetchImpl, clock: travelMockInstance.clock },
  );
  assert.equal(matrixRoute.status, 200);
  const matrixBody = await matrixRoute.json();
  assert.equal(matrixBody.mode, 'matrix');
  assert.equal(matrixBody.pairs, 2);

  travelMockInstance.setRouteFail(true);
  const travelFail = await zoneTravelRoute(
    new Request('https://atlas.local/api/atlas/zone-travel?from=2.50,48.95&to=2.51,48.96'),
    {},
    { fetchImpl: travelMockInstance.fetchImpl, clock: travelMockInstance.clock },
  );
  assert.equal(travelFail.status, 503);
  const travelFailBody = await travelFail.json();
  assert.equal(travelFailBody.ok, false);
  assert.equal(travelFailBody.blocked.responseStatus, 503);
  assert.ok(travelFailBody.blocked.bytes > 0);
  assert.match(travelFailBody.error, /objets lus/);

  const badTravel = await zoneTravelRoute(new Request('https://atlas.local/api/atlas/zone-travel?from=bad&to=bad'), {});
  assert.equal(badTravel.status, 503);
  const badMax = await zoneTravelRoute(new Request('https://atlas.local/api/atlas/zone-travel?points=1,1;2,2&maxPoints=1'), {});
  assert.equal(badMax.status, 400);

  const worker = readFileSync('scripts/site-worker.mjs', 'utf8');
  const http = readFileSync('scripts/atlas-http.mjs', 'utf8');
  assert.ok(worker.includes('zoneTravelRoute') && worker.includes('ZONE_TRAVEL_ROUTE'));
  assert.ok(worker.includes('zoneReferentialsRoute') && worker.includes('ZONE_REFERENTIALS_ROUTE'));
  assert.ok(http.includes(ZONE_TRAVEL_ROUTE) && http.includes(ZONE_REFERENTIALS_ROUTE));
  assert.equal(ZONE_TRAVEL_ROUTE, '/api/atlas/zone-travel');
  assert.equal(ZONE_REFERENTIALS_ROUTE, '/api/atlas/zone-referentials');
});

/* ---------- 7. Front ---------- */
test('étape 11 — front : 3 nouvelles couches dans zone-flux, filtres NAF/effectif transmis, live-layers fusionne le catalogue', async () => {
  const code = readFileSync('public/atlas/zone-flux.js', 'utf8');
  let requested = null;
  const payload = {
    ok: true,
    geometryKind: 'point',
    objects: 1,
    pages: 1,
    bytes: 987,
    latencyMs: 51,
    fetchedAt: '2026-12-16T10:00:00.000Z',
    source: { name: 'API Recherche d’Entreprises', endpoint: 'https://entreprises.exemple.test/near_point', license: 'Licence Ouverte 2.0' },
    features: [{ id: 'etab-1', geometry: 'point', lat: 44.84, lon: 1.5, title: 'Alpha — 1 rue A', properties: { naf: '99.99Z' } }],
  };
  const sandbox = {
    window: {},
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    fetch: async (url) => {
      requested = String(url);
      return { ok: true, status: 200, json: async () => payload };
    },
    Date,
    Math,
    Number,
    Array,
    Object,
    Error,
    String,
    RegExp,
    JSON,
    Promise,
    console,
  };
  sandbox.window = sandbox;
  new Script(code).runInNewContext(sandbox);
  const flux = sandbox.window.ATLAS_ZONE_FLUX;
  const catalog = flux.catalog();
  assert.equal(catalog.length, 7);
  assert.deepEqual(catalog.map((entry) => entry.id), [
    'fr-ban-adresses',
    'fr-cadastre-parcels',
    'fr-dvf-sales',
    'fr-georisques-risks',
    'fr-entreprises',
    'fr-population-communes',
    'fr-permis-construire',
  ]);
  assert.equal(flux.has('fr-entreprises'), true);
  assert.equal(flux.has('fr-population-communes'), true);
  assert.equal(flux.has('fr-permis-construire'), true);
  assert.deepEqual(Array.from(flux.layer('fr-entreprises').filters), ['naf', 'effectif']);
  assert.equal(flux.layer('fr-population-communes').fallback, 'fr-population-communes');
  assert.equal(flux.layer('fr-permis-construire').fallback, 'fr-permis-construire');
  assert.equal(flux.use('fr-entreprises', { zoom: 100 }), false);
  assert.equal(flux.use('fr-entreprises', { zoom: 500 }), true);
  assert.equal(flux.use('fr-population-communes', { zoom: 100 }), true);
  assert.equal(flux.use('fr-permis-construire', { zoom: 200 }), true);
  const cam = { lat: 44.84, lon: 1.5, zoom: 500, lens: 'Carte', CX: 500, CY: 400, W: 1000, H: 800 };
  const snapshot = await flux.read('fr-entreprises', cam, { bbox: [1.4, 44.8, 1.6, 44.9], filters: { naf: '99.99Z', effectif: '11' } });
  assert.equal(requested.includes('layer=entreprises'), true);
  assert.equal(requested.includes('naf=99.99Z'), true);
  assert.equal(requested.includes('effectif=11'), true);
  assert.equal(requested.includes('bbox=1.40000,44.80000,1.60000,44.90000'), true);
  assert.equal(snapshot.kind, 'points');
  assert.equal(snapshot.records.length, 1);
  assert.equal(snapshot.count, 1);
  const camPopulation = { ...cam, zoom: 100 };
  await flux.read('fr-population-communes', camPopulation, { bbox: [1, 1, 2, 2] });
  assert.equal(requested.includes('layer=population'), true);
  await flux.read('fr-permis-construire', camPopulation, { bbox: [1, 1, 2, 2] });
  assert.equal(requested.includes('layer=permis'), true);
  const live = readFileSync('public/atlas/live-layers.js', 'utf8');
  assert.ok(live.includes('mergedCatalog') && live.includes('ATLAS_ZONE_FLUX?.catalog?.()'), 'live-layers fusionne le catalogue zone sans doublon');
  assert.ok(live.includes("'fr-entreprises'") && live.includes("'fr-population-communes'") && live.includes("'fr-permis-construire'"));
  const html = readFileSync('index.html', 'utf8');
  assert.ok(html.includes('/atlas/zone-flux.js?v=20261216c'));
  assert.ok(html.includes('/atlas/live-layers.js?v=20261217a'));
});

/* ---------- 8. Flux réels + nbval 100 ---------- */
function seededRandom(seedText) {
  let seed = [...seedText].reduce((sum, char) => sum + char.charCodeAt(0), 0) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

test('étape 11 — flux réels : entreprises, population, permis, géocodage, itinéraire, matrice et nbval 100/100 par nouvelle couche', { timeout: 300000 }, async () => {
  resetZoneFluxCaches();
  const seeds = {};

  // Entreprises : centre de Bordeaux, filtre NAF découvert dans le référentiel.
  const entBbox = [-0.5785, 44.8375, -0.5775, 44.8385];
  const ent = await queryZoneFlux({ layerId: 'entreprises', bbox: entBbox, zoom: 500, naf: '56.10A' });
  assert.ok(ent.objects > 0, 'entreprises : établissements actifs dans la zone');
  assert.equal(ent.complete, true);
  assert.equal(ent.geometryKind, 'point');
  assert.ok(ent.pages >= 1 && ent.bytes > 0 && ent.latencyMs >= 0);
  assert.equal(ent.discovery.naf.count, 732, 'référentiel NAF complet lu à la source');
  assert.deepEqual(ent.filters.naf.codes, ['56.10A']);
  assert.equal(ent.discovery.naf.cached, false);
  assert.ok(ent.filters.naf.labels['56.10A']);
  assert.ok(!ent.blockages.some((b) => /Zone vide/.test(b.reason)));
  seeds.entreprises = 0;
  const entRandom = seededRandom('entreprises');
  for (let i = 0; i < 100; i += 1) {
    const record = ent.features[Math.floor(entRandom() * ent.features.length)];
    assert.ok(record && record.id && record.title, 'entreprises : objet complet');
    assert.equal(record.geometry, 'point');
    assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'entreprises : latitude');
    assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'entreprises : longitude');
    assert.ok(Math.abs(record.lat) > 0.0001 || Math.abs(record.lon) > 0.0001, 'entreprises : jamais 0,0');
    assert.ok(record.lon >= entBbox[0] - 1e-6 && record.lon <= entBbox[2] + 1e-6, 'entreprises : lon dans la zone');
    assert.ok(record.lat >= entBbox[1] - 1e-6 && record.lat <= entBbox[3] + 1e-6, 'entreprises : lat dans la zone');
    assert.equal(record.properties.naf, '56.10A', 'entreprises : filtre NAF respecté');
    assert.equal(typeof record.properties.naf_label, 'string');
    assert.ok(record.properties.naf_label.length > 0, 'entreprises : libellé NAF issu du référentiel');
    assert.equal(record.properties.etablissement_actif, true);
    assert.equal(typeof record.properties.tranche_effectif, 'string');
    seeds.entreprises += 1;
  }
  assert.equal(seeds.entreprises, 100);
  const entCached = await queryZoneFlux({ layerId: 'entreprises', bbox: entBbox, zoom: 500, naf: '56.10A' });
  assert.equal(entCached.cached, true);

  // Population : 9 communes du sud-Gironde, un appel Melodi par commune.
  const popBbox = [0.0, 44.75, 0.03, 44.78];
  const pop = await queryZoneFlux({ layerId: 'population', bbox: popBbox, zoom: 500 });
  assert.ok(pop.objects >= 5, 'population : communes de la zone');
  assert.equal(pop.complete, true);
  assert.equal(pop.geometryKind, 'point');
  assert.equal(pop.pages, pop.objects, 'population : une page Melodi par commune');
  assert.ok(pop.bytes > 0 && pop.latencyMs >= 0);
  assert.ok(Number.isFinite(pop.millesime) && pop.millesime >= 2023, 'population : millésime récent');
  assert.match(pop.dataset, /POPULATIONS_REFERENCE/i);
  assert.equal(pop.populationMeasure, 'PMUN');
  assert.equal(pop.geoMode, 'COM');
  assert.equal(pop.missingCommunes.length, 0);
  seeds.population = 0;
  const popRandom = seededRandom('population');
  for (let i = 0; i < 100; i += 1) {
    const record = pop.features[Math.floor(popRandom() * pop.features.length)];
    assert.ok(record && record.id && record.title, 'population : objet complet');
    assert.equal(record.geometry, 'point');
    assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'population : latitude');
    assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'population : longitude');
    assert.ok(Math.abs(record.lat) > 0.0001 || Math.abs(record.lon) > 0.0001, 'population : jamais 0,0');
    assert.match(record.properties.code_insee, /^\d{5}$/);
    assert.equal(typeof record.properties.nom, 'string');
    assert.ok(Number.isInteger(record.properties.population) && record.properties.population > 0, 'population : entier > 0');
    assert.equal(record.properties.millesime, pop.millesime);
    assert.equal(record.properties.population_municipale, record.properties.population);
    seeds.population += 1;
  }
  assert.equal(seeds.population, 100);

  // Permis : zone rurale dense du sud-Gironde, lignes DiDo ciblées, index BAN bbox
  // et géocodage par lots ; les retombées centre de commune sont refusées et comptées.
  const permisBbox = [0.0, 44.75, 0.03, 44.78];
  const permis = await queryZoneFlux({ layerId: 'permis', bbox: permisBbox, zoom: 500 });
  assert.ok(permis.objects > 0, 'permis : autorisations localisées dans la zone');
  assert.equal(permis.localization.total, permis.objectsRead, 'taux de localisation exposé sur le total lu');
  assert.ok(permis.localization.localized + permis.localization.nonLocalized === permis.localization.total);
  assert.ok(permis.localization.byMethod.cadastre + permis.localization.byMethod.geocode >= permis.objects);
  assert.equal(permis.localization.cadastre.available, true);
  assert.equal(typeof permis.localization.banIndex.available, 'boolean');
  assert.ok(permis.localization.banIndex.records >= 0);
  assert.equal(permis.complete, true);
  assert.equal(permis.geometryKind, 'point');
  assert.ok(permis.pages >= 1 && permis.bytes > 0 && permis.latencyMs >= 0);
  assert.match(permis.dataset, /permis de construire|autorisations d’urbanisme/i);
  assert.match(permis.source.endpoint, /\/csv$/);
  assert.ok(permis.requests.some((r) => /\/csv(\?|$)/.test(r.url)), 'CSV ciblé par commune lu');
  assert.ok(permis.requests.filter((r) => /\/csv(\?|$)/.test(r.url)).every((r) => /[?&]COMM=eq%3A|[?&]COMM=eq:/.test(r.url)), 'jamais de CSV national');
  assert.equal(permis.millesime, '2026-11');
  assert.ok(permis.discovery.range.metadata.length >= 1);
  assert.equal(permis.discovery.range.metadata[0].millesime, '2026-11');
  assert.ok(permis.communes.some((c) => c.code === '33372' && c.name === 'Saint-Antoine-du-Queyret'));
  assert.ok(permis.communes.length >= 5, 'plusieurs communes rurales dans la zone dense');
  seeds.permis = 0;
  const permisRandom = seededRandom('permis');
  for (let i = 0; i < 100; i += 1) {
    const record = permis.features[Math.floor(permisRandom() * permis.features.length)];
    assert.ok(record && record.id && record.title, 'permis : objet complet');
    assert.equal(record.geometry, 'point');
    assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'permis : latitude');
    assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'permis : longitude');
    assert.ok(Math.abs(record.lat) > 0.0001 || Math.abs(record.lon) > 0.0001, 'permis : jamais 0,0');
    assert.ok(record.lon >= permisBbox[0] - 1e-6 && record.lon <= permisBbox[2] + 1e-6, 'permis : lon dans la zone');
    assert.ok(record.lat >= permisBbox[1] - 1e-6 && record.lat <= permisBbox[3] + 1e-6, 'permis : lat dans la zone');
    assert.match(record.properties.commune_insee, /^33\d{3}$/);
    assert.equal(record.properties.millesime, '2026-11');
    assert.equal(typeof record.properties.type_autorisation, 'string');
    assert.equal(typeof record.properties.numero_dossier, 'string');
    assert.equal(typeof record.properties.adresse, 'string');
    assert.equal(typeof record.properties.adresse_geocodee, 'string');
    assert.ok(['source', 'ban', 'cadastre', 'geocode'].includes(record.properties.methode_localisation));
    assert.ok(record.properties.NB_LGT_TOT_CREES !== undefined || record.properties.DATE_REELLE_AUTORISATION !== undefined || record.properties.DENOM_DEM !== undefined);
    seeds.permis += 1;
  }
  assert.equal(seeds.permis, 100);

  // Géocodage / itinéraire / matrice réels.
  const geocode = await geocodeQuery('1 place Pey Berland Bordeaux');
  assert.equal(geocode.ok, true);
  assert.ok(geocode.lon > -0.62 && geocode.lon < -0.54, 'géocodage : longitude Bordeaux');
  assert.ok(geocode.lat > 44.80 && geocode.lat < 44.88, 'géocodage : latitude Bordeaux');
  assert.equal(geocode.pages, 1);
  assert.ok(geocode.bytes > 0 && geocode.latencyMs >= 0);
  assert.match(geocode.source.endpoint, /\/geocodage\/search/);
  const route = await queryZoneTravel({ from: '-0.5792,44.8378', to: '-0.556,44.83', profile: 'car' });
  assert.equal(route.ok, true);
  assert.equal(route.mode, 'route');
  assert.ok(route.distance > 0, 'itinéraire : distance réelle');
  assert.ok(route.duration > 0, 'itinéraire : durée réelle');
  assert.equal(route.geometry.type, 'LineString');
  assert.ok(route.geometry.coordinates.length >= 2, 'itinéraire : géométrie complète');
  assert.equal(route.pages, 1);
  assert.ok(route.bytes > 0 && route.latencyMs >= 0);
  assert.match(route.source.endpoint, /\/navigation\/itineraire/);
  const matrix = await queryZoneTravel({ points: '-0.5792,44.8378;-0.556,44.83', profile: 'car' });
  assert.equal(matrix.ok, true);
  assert.equal(matrix.mode, 'matrix');
  assert.equal(matrix.pairs, 2);
  assert.equal(matrix.limit.maxPoints, 50);
  assert.equal(matrix.matrix.distances[0][0], 0);
  assert.equal(matrix.matrix.durations[0][0], 0);
  assert.ok(matrix.matrix.distances[0][1] > 0 && matrix.matrix.distances[1][0] > 0, 'matrice : distances positives');
  assert.ok(matrix.matrix.durations[0][1] > 0 && matrix.matrix.durations[1][0] > 0, 'matrice : durées positives');
  assert.equal(matrix.distanceUnit, 'meter');
  assert.equal(matrix.timeUnit, 'second');
  if (matrix.matrixMethod === 'osrm-table') {
    assert.equal(matrix.routeCalls, 0, 'table OSRM : un seul appel');
    assert.equal(matrix.pages, 1);
    assert.match(matrix.source.endpoint, /\/table\/v1\/driving\//);
  } else {
    assert.equal(matrix.matrixMethod, 'geopf-pairs');
    assert.equal(matrix.routeCalls, 2);
    assert.equal(matrix.pages, 2);
    assert.match(matrix.source.endpoint, /\/navigation\/itineraire/);
  }
  assert.deepEqual(seeds, { entreprises: 100, population: 100, permis: 100 });
});

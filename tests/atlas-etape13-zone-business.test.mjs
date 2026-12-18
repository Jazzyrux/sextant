import assert from 'node:assert/strict';
import test from 'node:test';

import { queryZoneFlux, resetZoneFluxCaches, ZoneFluxError } from '../src/layers/franceIgn/zoneFlux.js';
import { queryZoneTravel, resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';

const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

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

function communeFeature({ code = '99999', name = 'Commune test', bounds = [0, 0, 3, 3], department = '99' } = {}) {
  const [w, s, e, n] = bounds;
  return {
    type: 'Feature',
    id: `commune.${code}`,
    geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    properties: { code_insee: code, nom_officiel: name, code_insee_du_departement: department },
  };
}

function wfsCaps() {
  return capsXml([
    {
      name: 'SERVICE_TEST:ban_libre',
      title: 'Base Adresse Nationale',
      abstract: 'Adresses nationales',
    },
    {
      name: 'SERVICE_TEST:commune_libre',
      title: 'Limites administratives mises a jour en continu - commune',
      abstract: 'Limites administratives mises a jour en continu (ADMIN EXPRESS) - commune ; édition 2026-12-15',
    },
  ], { countDefault: 7, href: 'https://data.geopf.fr/wfs' });
}

function permisResolveMock({ rows, banFeatures = [], cadastreFeatures = [], lieuxDitFeatures = [], geoMode = 'ok', communes = [communeFeature({ bounds: [0, 44.7, 0.05, 44.8] })] } = {}) {
  let now = 1_000_000;
  const clock = () => now;
  const requests = [];
  let geocodeCalls = 0;
  const meta = {
    rid: 'rid1',
    title: "Liste des autorisations d'urbanisme créant des logements",
    millesime: '2026-11',
    rows: rows.length,
    columns: ['COMM', 'TYPE_DAU', 'NUM_DAU', 'DENOM_DEM', 'DATE_REELLE_AUTORISATION', 'ADR_NUM_TER', 'ADR_LIBVOIE_TER', 'ADR_LIEUDIT_TER', 'ADR_LOCALITE_TER', 'ADR_CODPOST_TER', 'NB_LGT_TOT_CREES'],
  };
  const fetchImpl = async (url) => {
    now += 5;
    const parsed = new URL(String(url));
    const raw = String(url);
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      const q = parsed.searchParams.get('q') || '';
      if (/geocodage/i.test(q)) {
        return jsonRes({ data: [{ title: 'API Géoplateforme - Géocodage', base_api_url: 'https://geo.exemple.test/geocodage' }] });
      }
      if (/cadastre/i.test(q)) {
        return jsonRes({ data: [{ title: 'API Cadastre', base_api_url: 'https://cadastre.exemple.test/bundler/cadastre-etalab/' }] });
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
      return jsonRes(meta);
    }
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname === '/dido/api/v1/datafiles/rid1/rows') {
      return jsonRes({ total: rows.length, page: 1, pageSize: 100, data: rows, nextPage: null });
    }
    if (parsed.hostname === 'cadastre.exemple.test' && parsed.pathname.endsWith('/geojson/parcelles')) {
      return jsonRes({ type: 'FeatureCollection', features: cadastreFeatures });
    }
    if (parsed.hostname === 'cadastre.exemple.test' && parsed.pathname.endsWith('/geojson/lieux_dits')) {
      return jsonRes({ type: 'FeatureCollection', features: lieuxDitFeatures });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/getcapabilities') {
      return jsonRes({ operations: [{ id: 'search', url: '/search?', parameters: [{ name: 'q' }, { name: 'limit' }] }] });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/search') {
      geocodeCalls += 1;
      if (geoMode === 'fail') return new Response('Géocodage coupé', { status: 503 });
      const q = parsed.searchParams.get('q') || '';
      return jsonRes({
        features: [{
          geometry: { type: 'Point', coordinates: [0.03, 44.73] },
          properties: {
            label: geoMode === 'coarse' ? 'Commune test' : `${q} · 99999 Commune test`,
            score: geoMode === 'coarse' ? 0.5 : 0.9,
            type: geoMode === 'coarse' ? 'municipality' : 'housenumber',
            citycode: '99999',
          },
        }],
      });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') {
      return new Response(wfsCaps(), { headers: { 'Content-Type': 'application/xml' } });
    }
    if (parsed.searchParams.get('request') === 'GetFeature') {
      if (/ban_libre/i.test(raw)) {
        return jsonRes({
          type: 'FeatureCollection',
          numberMatched: banFeatures.length,
          numberReturned: banFeatures.length,
          features: banFeatures,
        });
      }
      return jsonRes({
        type: 'FeatureCollection',
        numberMatched: communes.length,
        numberReturned: communes.length,
        features: communes,
      });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, clock, requests, get geocodeCalls() { return geocodeCalls; } };
}

test('étape 13 — permis : coordonnées source, lieux-dits par index BAN bbox, repli géocodage par lots et taux par méthode', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const rows = [
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'S1', DENOM_DEM: 'Source', DATE_REELLE_AUTORISATION: '2026-01-01',
      ADR_NUM_TER: '10', ADR_LIBVOIE_TER: 'Rue Source', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999',
      latitude: 44.71, longitude: 0.01, NB_LGT_TOT_CREES: 1,
    },
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'S2', DENOM_DEM: 'Lieu-dit BAN', DATE_REELLE_AUTORISATION: '2026-02-01',
      ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LIEUDIT_TER: 'SAINT-FLORIN', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999',
      NB_LGT_TOT_CREES: 1,
    },
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'S3', DENOM_DEM: 'Lieu-dit géocodé', DATE_REELLE_AUTORISATION: '2026-03-01',
      ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LIEUDIT_TER: 'LE BOURG', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999',
      NB_LGT_TOT_CREES: 1,
    },
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'S4', DENOM_DEM: 'Sans adresse', DATE_REELLE_AUTORISATION: '2026-04-01',
      ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LOCALITE_TER: '', ADR_CODPOST_TER: '', NB_LGT_TOT_CREES: 1,
    },
  ];
  const banFeatures = [{
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [0.02, 44.72] },
    properties: { numero: '', nom_voie: '', nom_ld: 'Saint-Florin', code_postal: '99999', nom_commune: 'Commune test' },
  }];
  const mock = permisResolveMock({ rows, banFeatures });
  const result = await queryZoneFlux({
    layerId: 'permis',
    bbox: [0, 44.7, 0.05, 44.8],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache: new Map(),
  });
  assert.equal(result.objects, 3);
  assert.equal(result.objectsRead, 4);
  assert.equal(result.excluded.missingAddress, 1);
  assert.equal(result.excluded.missingGeocode, 0);
  assert.equal(result.excluded.outsideBbox, 0);
  assert.equal(result.localization.total, 4);
  assert.equal(result.localization.localized, 3);
  assert.equal(result.localization.nonLocalized, 1);
  assert.equal(result.localization.placed, 3);
  assert.equal(result.localization.rate, 0.75);
  assert.deepEqual(result.localization.byMethod, { source: 1, ban: 1, cadastre: 0, geocode: 1, derived: 0 });
  assert.deepEqual(result.localization.placedByMethod, { source: 1, ban: 1, cadastre: 0, geocode: 1, derived: 0 });
  assert.equal(result.localization.banIndex.available, true);
  assert.equal(result.localization.banIndex.records, 1);
  assert.ok(result.localization.banIndex.keys >= 1);
  assert.equal(result.localization.banIndex.matched, 1);
  const byNum = new Map(result.features.map((f) => [f.properties.numero_dossier, f]));
  assert.equal(byNum.get('S1').properties.methode_localisation, 'source');
  assert.equal(byNum.get('S1').lat, 44.71);
  assert.equal(byNum.get('S1').lon, 0.01);
  assert.equal(byNum.get('S2').properties.methode_localisation, 'ban');
  assert.equal(byNum.get('S2').lat, 44.72);
  assert.equal(byNum.get('S2').lon, 0.02);
  assert.match(byNum.get('S2').properties.adresse, /SAINT-FLORIN/);
  assert.equal(byNum.get('S3').properties.methode_localisation, 'geocode');
  assert.equal(byNum.get('S3').lat, 44.73);
  assert.match(byNum.get('S3').properties.adresse, /LE BOURG/);
  assert.equal(mock.geocodeCalls, 1, 'seule l’adresse hors source et hors BAN est géocodée');
  const banRequest = mock.requests.find((u) => /ban_libre/i.test(u) && /GetFeature/i.test(decodeURIComponent(u)));
  assert.ok(banRequest, 'index BAN interrogé par le WFS en mode bbox');
  assert.match(decodeURIComponent(banRequest), /bbox|BBOX/);
  const blockage = result.blockages.find((b) => /Permis non localisés/.test(b.reason));
  assert.ok(blockage);
  assert.match(blockage.response, /adresses_absentes=1/);
  assert.match(blockage.response, /non_géocodées=0/);
  assert.match(blockage.response, /localisés=3\/4/);
  assert.match(blockage.response, /BAN=1/);
  assert.ok(mock.requests.filter((u) => /\/csv(\?|$)/.test(u)).every((u) => /[?&]COMM=eq%3A|[?&]COMM=eq:/.test(u)), 'CSV filtré par commune, jamais global');
});

test('étape 13 — permis : localisation par parcelle cadastrale et lieu-dit, sans point au centre', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const rows = [
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'P1', DENOM_DEM: 'Parcelle', DATE_REELLE_AUTORISATION: '2026-01-01',
      ADR_NUM_TER: '1', ADR_LIBVOIE_TER: 'PELINE', ADR_LIEUDIT_TER: '', ADR_LOCALITE_TER: 'RUCH', ADR_CODPOST_TER: '33350',
      SEC_CADASTRE1: 'ZE', NUM_CADASTRE1: '92', NB_LGT_TOT_CREES: 1,
    },
    {
      COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'L1', DENOM_DEM: 'Lieu-dit', DATE_REELLE_AUTORISATION: '2026-01-01',
      ADR_NUM_TER: '', ADR_LIBVOIE_TER: 'LOT 2', ADR_LIEUDIT_TER: '', ADR_LOCALITE_TER: 'RUCH', ADR_CODPOST_TER: '33350',
      SEC_CADASTRE1: 'ZO', NUM_CADASTRE1: '298', NB_LGT_TOT_CREES: 1,
    },
  ];
  const parcel = {
    type: 'Feature',
    properties: { section: 'ZE', numero: '92', commune: '99999' },
    geometry: { type: 'Polygon', coordinates: [[[0.009, 44.759], [0.011, 44.759], [0.011, 44.761], [0.009, 44.761], [0.009, 44.759]]] },
  };
  const lieu = {
    type: 'Feature',
    properties: { nom: 'LOT 2', commune: '99999' },
    geometry: { type: 'Polygon', coordinates: [[[0.019, 44.769], [0.021, 44.769], [0.021, 44.771], [0.019, 44.771], [0.019, 44.769]]] },
  };
  const mock = permisResolveMock({ rows, banFeatures: [], cadastreFeatures: [parcel], lieuxDitFeatures: [lieu] });
  const result = await queryZoneFlux({
    layerId: 'permis', bbox: [0, 44.7, 0.05, 44.8], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map(),
  });
  assert.equal(result.objects, 2);
  assert.equal(result.localization.localized, 2);
  assert.equal(result.localization.byMethod.cadastre, 2);
  assert.equal(result.localization.placedByMethod.cadastre, 2);
  assert.equal(result.localization.cadastre.available, true);
  assert.equal(result.localization.cadastre.parcels, 1);
  assert.equal(result.localization.cadastre.lieuxDits, 1);
  assert.equal(result.localization.cadastre.matched, 2);
  assert.equal(mock.geocodeCalls, 0, 'aucun géocodage quand le cadastre localise');
  const byNum = new Map(result.features.map((f) => [f.properties.numero_dossier, f]));
  assert.equal(byNum.get('P1').properties.methode_localisation, 'cadastre');
  assert.match(byNum.get('P1').properties.adresse_geocodee, /Parcelle ZE 92/);
  assert.ok(byNum.get('P1').lon >= 0.009 && byNum.get('P1').lon <= 0.011);
  assert.ok(byNum.get('P1').lat >= 44.759 && byNum.get('P1').lat <= 44.761);
  assert.equal(byNum.get('L1').properties.methode_localisation, 'cadastre');
  assert.match(byNum.get('L1').properties.adresse_geocodee, /Lieu-dit LOT 2/);
  assert.ok(byNum.get('L1').lon >= 0.019 && byNum.get('L1').lon <= 0.021);
  assert.ok(mock.requests.some((u) => /cadastre\.exemple\.test.*\/geojson\/parcelles/.test(u)));
  assert.ok(mock.requests.some((u) => /cadastre\.exemple\.test.*\/geojson\/lieux_dits/.test(u)));
});

test('étape 13 — permis : une adresse précise qui retombe au centre de la commune est comptée non localisée, pas posée', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const rows = [{
    COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'C1', DENOM_DEM: 'Retombée centre', DATE_REELLE_AUTORISATION: '2026-01-01',
    ADR_NUM_TER: '02', ADR_LIBVOIE_TER: '', ADR_LIEUDIT_TER: 'LD PISSOT NORD', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999',
    NB_LGT_TOT_CREES: 1,
  }];
  const mock = permisResolveMock({ rows, banFeatures: [], geoMode: 'coarse' });
  const result = await queryZoneFlux({
    layerId: 'permis', bbox: [0, 44.7, 0.05, 44.8], zoom: 500, fetchImpl: mock.fetchImpl, clock: mock.clock, cache: new Map(),
  });
  assert.equal(result.objects, 1, 'lieu-dit rural posé au centre de commune, marqué dérivé');
  assert.equal(result.excluded.coarseGeocode, 0);
  assert.equal(result.excluded.missingGeocode, 0);
  assert.equal(result.localization.localized, 1);
  assert.equal(result.localization.nonLocalized, 0);
  assert.equal(result.localization.derived, 1);
  assert.equal(result.localization.byMethod.derived, 1);
  assert.equal(result.features[0].derived, true);
  assert.equal(result.features[0].derivedMethod, 'commune-center');
  assert.match(result.features[0].positionBasis, /lieu-dit rural/);
  assert.equal(result.localization.rate, 1);
  assert.equal(result.unplaced, 0);
});

test('étape 13 — permis : plafond sur les adresses uniques restantes, blocage explicite avant tout géocodage', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const rows = ['AA', 'BB'].map((num, i) => ({
    COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: num, DENOM_DEM: `Demandeur ${i}`, DATE_REELLE_AUTORISATION: '2026-01-01',
    ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LIEUDIT_TER: `LIEU ${num}`, ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '99999',
    NB_LGT_TOT_CREES: 1,
  }));
  const mock = permisResolveMock({ rows, banFeatures: [] });
  await assert.rejects(
    () => queryZoneFlux({
      layerId: 'permis',
      bbox: [0, 44.7, 0.05, 44.8],
      zoom: 500,
      fetchImpl: mock.fetchImpl,
      clock: mock.clock,
      cache: new Map(),
      maxGeocode: 1,
    }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /plafond technique de géocodage/i);
      assert.deepEqual(error.details.limit, { maxGeocode: 1 });
      assert.match(error.details.response, /adresses_uniques=2/);
      assert.match(error.details.response, /autorisations=2/);
      assert.match(error.details.response, /maximum géocodable=1/);
      assert.equal(mock.geocodeCalls, 0);
      return true;
    },
  );
});

function travelTableMock({ mode = 'ok' } = {}) {
  resetZoneBusinessCaches();
  let now = 5_000_000;
  const clock = () => now;
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); now += ms; };
  const requests = [];
  let routeCalls = 0;
  const distances = [[0, 1234.5], [1234.5, 0]];
  const durations = [[0, 321], [321, 0]];
  const fetchImpl = async (url) => {
    now += 5;
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      if (/itineraire/i.test(parsed.searchParams.get('q') || '')) {
        return jsonRes({
          data: [{
            title: 'API Géoplateforme - Calcul d’itinéraire',
            base_api_url: 'https://nav.exemple.test/navigation',
            business_documentation_url: 'https://docs.exemple.test/nav',
          }],
        });
      }
      return jsonRes({ data: [] });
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
    if (parsed.hostname === 'docs.exemple.test' && parsed.pathname === '/nav') {
      return new Response('<html><body><a href="/navigation/itineraire">Itinéraire</a></body></html>', { headers: { 'Content-Type': 'text/html' } });
    }
    if (parsed.hostname === 'nav.exemple.test' && parsed.pathname === '/navigation/itineraire') {
      routeCalls += 1;
      return jsonRes({
        resource: 'test-engine', distance: 1234.5, duration: 321, distanceUnit: 'meter', timeUnit: 'second',
        geometry: { type: 'LineString', coordinates: [[2.35, 48.85], [2.36, 48.86]] },
        profile: 'car', optimization: 'fastest', crs: 'EPSG:4326',
      });
    }
    if (parsed.hostname === 'router.project-osrm.org') {
      if (mode === 'fail') return new Response('OSRM coupé', { status: 404 });
      if (mode === 'second') return jsonRes({ code: 'InvalidQuery', message: 'invalid' });
      return jsonRes({ code: 'Ok', distances, durations });
    }
    if (parsed.hostname === 'routing.openstreetmap.de') {
      if (mode === 'fail') return new Response('OSRM coupé', { status: 500 });
      if (mode === 'second') {
        assert.match(parsed.pathname, /\/routed-car\/table\/v1\/driving\//);
        return jsonRes({ code: 'Ok', distances, durations });
      }
      return jsonRes({ code: 'Ok', distances, durations });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, clock, sleep, sleeps, requests, get routeCalls() { return routeCalls; } };
}

test('étape 13 — matrice : OSRM public table utilisée quand elle répond, un seul appel, débit régulé', async () => {
  const mock = travelTableMock({ mode: 'ok' });
  const first = await queryZoneTravel({
    points: '2.35,48.85;2.36,48.86',
    profile: 'car',
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    sleep: mock.sleep,
    cache: new Map(),
  });
  assert.equal(first.mode, 'matrix');
  assert.equal(first.matrixMethod, 'osrm-table');
  assert.equal(first.routeCalls, 0);
  assert.equal(first.pages, 1);
  assert.deepEqual(first.matrix.distances, [[0, 1234.5], [1234.5, 0]]);
  assert.deepEqual(first.matrix.durations, [[0, 321], [321, 0]]);
  assert.equal(first.limit.maxPoints, 50, 'plafond de 50 points chiffré');
  assert.match(first.source.endpoint, /^https:\/\/router\.project-osrm\.org\/table\/v1\/driving\/2\.35,48\.85;2\.36,48\.86\?/);
  assert.equal(first.tableAttempts.length, 1);
  assert.equal(first.tableAttempts[0].ok, true);
  assert.equal(mock.routeCalls, 0, 'aucun appel itinéraire quand table répond');

  const second = await queryZoneTravel({
    points: '2.35,48.85;2.37,48.87',
    profile: 'car',
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    sleep: mock.sleep,
    cache: new Map(),
  });
  assert.equal(second.matrixMethod, 'osrm-table');
  assert.ok(mock.sleeps.some((ms) => ms >= 985 && ms <= 1000), `intervalle minimal OSRM respecté : ${mock.sleeps.join(',')}`);
}); 

test('étape 13 — matrice : OSRM table en échec ou invalide, repli chiffré sur les paires itinéraire', async () => {
  const failed = travelTableMock({ mode: 'fail' });
  const fallback = await queryZoneTravel({
    points: '2.35,48.85;2.36,48.86',
    profile: 'car',
    fetchImpl: failed.fetchImpl,
    clock: failed.clock,
    sleep: failed.sleep,
    cache: new Map(),
  });
  assert.equal(fallback.mode, 'matrix');
  assert.equal(fallback.matrixMethod, 'geopf-pairs');
  assert.equal(fallback.routeCalls, 2);
  assert.equal(fallback.pages, 2);
  assert.deepEqual(fallback.matrix.distances, [[0, 1234.5], [1234.5, 0]]);
  assert.equal(fallback.limit.maxPoints, 50);
  assert.equal(fallback.tableAttempts.length, 2);
  assert.deepEqual(fallback.tableAttempts.map((a) => a.status), [404, 500]);
  assert.ok(fallback.tableProbe.bytes > 0);
  assert.match(fallback.source.name, /repli OSRM table/);

  const second = travelTableMock({ mode: 'second' });
  const switched = await queryZoneTravel({
    points: '2.35,48.85;2.36,48.86',
    profile: 'car',
    fetchImpl: second.fetchImpl,
    clock: second.clock,
    sleep: second.sleep,
    cache: new Map(),
  });
  assert.equal(switched.matrixMethod, 'osrm-table');
  assert.equal(switched.routeCalls, 0);
  assert.equal(switched.tableAttempts.length, 2);
  assert.equal(switched.tableAttempts[0].ok, false);
  assert.equal(switched.tableAttempts[1].ok, true);
  assert.match(switched.source.endpoint, /^https:\/\/routing\.openstreetmap\.de\/routed-car\/table\/v1\/driving\//);
  assert.equal(second.routeCalls, 0);
  assert.ok(second.sleeps.length === 0, 'deux bases distinctes ne se bloquent pas mutuellement');
});

function melodiPacingMock() {
  let now = 900_000;
  const clock = () => now;
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); now += ms; };
  const melodiTimes = [];
  const communes = ['99991', '99992', '99993'].map((code) => ({
    type: 'Feature',
    id: `commune.${code}`,
    geometry: { type: 'Polygon', coordinates: [[[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]]] },
    properties: { code_insee: code, nom_officiel: `Commune ${code}`, code_insee_du_departement: '99' },
  }));
  const fetchImpl = async (url) => {
    now += 5;
    const parsed = new URL(String(url));
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Melodi', base_api_url: 'https://melodi.exemple.test' }] });
    }
    if (parsed.hostname === 'melodi.exemple.test' && parsed.pathname === '/catalog/all') {
      return jsonRes([{
        identifier: 'DS_POP_TEST',
        title: [{ content: 'Populations de référence', lang: 'fr' }],
        abstract: [{ content: 'Population municipale et population totale pour les communes', lang: 'fr' }],
        product: [{ id: 'DS_POP_TEST_2023_CSV_FR' }],
      }]);
    }
    if (parsed.hostname === 'melodi.exemple.test' && parsed.pathname === '/data/DS_POP_TEST') {
      if (!parsed.searchParams.has('TERRITOIRE')) {
        return jsonRes({ observations: [{ dimensions: { TERRITOIRE: '2030-COM-99991', FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: { OBS_VALUE_NIVEAU: { value: 100 } } }] });
      }
      const terr = parsed.searchParams.get('TERRITOIRE') || '';
      const code = terr.split('-').pop();
      melodiTimes.push(now);
      return jsonRes({
        observations: [
          { dimensions: { TERRITOIRE: terr, FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_MUN' }, measures: { OBS_VALUE_NIVEAU: { value: Number(code) - 99900 } } },
          { dimensions: { TERRITOIRE: terr, FREQ: 'A', PERIODE: '2024', INDICATEUR: 'POP_TOT' }, measures: { OBS_VALUE_NIVEAU: { value: Number(code) - 99800 } } },
        ],
      });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') {
      return new Response(wfsCaps(), { headers: { 'Content-Type': 'application/xml' } });
    }
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: communes.length, numberReturned: communes.length, features: communes });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, clock, sleep, sleeps, melodiTimes };
}

test('étape 13 — Melodi : requêtes espacées d’au moins 2 s (30/min), aucune rafale, preuve de régulation', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const mock = melodiPacingMock();
  const result = await queryZoneFlux({
    layerId: 'population',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    sleep: mock.sleep,
    cache: new Map(),
  });
  assert.equal(result.objects, 3);
  assert.equal(result.melodi.minIntervalMs, 2000);
  assert.equal(result.melodi.maxRequestsPerMinute, 30);
  assert.equal(result.melodi.requests, 3);
  assert.equal(mock.melodiTimes.length, 3);
  for (let i = 1; i < mock.melodiTimes.length; i += 1) {
    assert.ok(mock.melodiTimes[i] - mock.melodiTimes[i - 1] >= 2000, `écart Melodi >= 2000 ms : ${mock.melodiTimes.join(',')}`);
  }
  assert.ok(mock.sleeps.length >= 2);
  assert.ok(mock.sleeps.every((ms) => ms > 0), 'aucune attente négative');
});

test('étape 53 — Melodi : la cadence fournisseur 30/min reste surchargeable par melodiMinIntervalMs', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const mock = melodiPacingMock();
  const result = await queryZoneFlux({
    layerId: 'population',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    sleep: mock.sleep,
    cache: new Map(),
    melodiMinIntervalMs: 0,
  });
  assert.equal(result.objects, 3);
  assert.equal(result.melodi.minIntervalMs, 0);
  assert.equal(result.melodi.maxRequestsPerMinute, null);
  assert.equal(result.melodi.providerLimit.maxRequestsPerMinute, 30);
  assert.match(result.melodi.providerLimit.source, /insee\.fr/);
  assert.equal(mock.sleeps.length, 0, 'aucune attente imposée quand la cadence est surchargée à 0');
});

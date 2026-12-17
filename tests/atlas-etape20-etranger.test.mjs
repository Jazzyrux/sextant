import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { simulationRoute, SIMULATION_ROUTE } from '../scripts/atlas-simulation.mjs';
import { resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import { agregerRapportQualite } from '../src/layers/atlas/simulationQualite.js';
import { runSimulationQualite } from '../scripts/atlas-simulation-qualite.mjs';
import { territoireScope } from '../src/layers/atlas/caseCatalogue.js';
import {
  RAYON_ETUDE_ETRANGER_DEG,
  bboxAutourPoint,
  centreGeometriePays,
  parseLibelleTerritoire,
  resetGeocodageMondeCaches,
  resoudrePaysMonde,
  resoudreTerritoireMonde,
} from '../src/layers/atlas/geocodageMonde.js';
import {
  SEUILS_RISQUES_OPEN_METEO,
  OVERPASS_VK_ENDPOINT,
  collecterDonneesMonde,
  comptesOsmMonde,
  endpointDreselPourBbox,
  endpointsOverpassPourBbox,
  lirePopulationEurostat,
  populationMonde,
  resetSourcesMondeCaches,
  risquesOpenMeteo,
  avisTedMonde,
} from '../src/layers/atlas/sourcesMonde.js';

const publicDir = new URL('../public/', import.meta.url);
const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const failResponse = (status = 503) => new Response('indisponible', { status });
const offlineOptions = {
  fetchImpl: async () => { throw new Error('offline'); },
  clock: () => Date.UTC(2026, 11, 17, 9, 5),
};

function assetsEnv() {
  return {
    ASSETS: {
      fetch: async (request) => {
        let url;
        try { url = new URL(request.url); } catch { return new Response('bad', { status: 400 }); }
        if (url.pathname.startsWith('/atlas/catalogue-cas/') || url.pathname.startsWith('/data/')) {
          try {
            const text = await readFile(new URL(`.${url.pathname}`, publicDir), 'utf8');
            return new Response(text, { headers: { 'Content-Type': 'application/json' } });
          } catch {
            return new Response('missing', { status: 404 });
          }
        }
        return new Response('not found', { status: 404 });
      },
    },
  };
}

function photonFeature({ name, countrycode, osmValue = 'city', lon, lat, state = null, population = null }) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      name,
      countrycode,
      country: name,
      ...(state ? { state } : {}),
      osm_key: osmValue === 'country' ? 'place' : 'place',
      osm_value: osmValue,
      type: osmValue,
      ...(population != null ? { population: String(population) } : {}),
    },
  };
}

function nominatimCandidate({ name, lat, lon, countryCode = 'de', type = 'city', addresstype = 'city', category = 'place', population = null, boundingbox = null }) {
  return {
    lat: String(lat),
    lon: String(lon),
    display_name: `${name}, pays`,
    name,
    address: { country_code: countryCode },
    category,
    type,
    addresstype,
    extratags: population != null ? { population: String(population) } : {},
    ...(boundingbox ? { boundingbox } : {}),
  };
}

test('géocodage mondial : libellés, bbox locale, centre pays et résolution ville/pays/région', async () => {
  assert.deepEqual(parseLibelleTerritoire('Italie — Lombardie'), {
    complet: true, pays: 'Italie', region: 'Lombardie',
  });
  assert.deepEqual(parseLibelleTerritoire('Berlin'), { complet: false, pays: null, region: 'Berlin' });
  const bbox = bboxAutourPoint(48.85, 2.35, RAYON_ETUDE_ETRANGER_DEG);
  assert.equal(bbox.length, 4);
  assert.ok(bbox[0] < 2.35 && bbox[2] > 2.35 && bbox[1] < 48.85 && bbox[3] > 48.85);
  const centre = centreGeometriePays({
    type: 'Polygon',
    coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]],
  });
  assert.equal(centre.lat, 1);
  assert.equal(centre.lon, 1);
  assert.deepEqual(centre.bounds, [0, 0, 2, 2]);

  resetGeocodageMondeCaches();
  const ville = await resoudreTerritoireMonde('Berlin', {
    clock: offlineOptions.clock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'nominatim.openstreetmap.org') {
        return jsonResponse([nominatimCandidate({
          name: 'Berlin', lat: 52.517, lon: 13.3889, population: 3850809,
          boundingbox: ['52.3', '52.7', '13.0', '13.8'],
        })]);
      }
      throw new Error(`fournisseur inattendu : ${url}`);
    },
  });
  assert.equal(ville.ok, true);
  assert.equal(ville.origine.fournisseur, 'nominatim');
  assert.equal(ville.origine.forme, 'point de la ville ou de la région');
  assert.equal(ville.origine.population, 3850809);
  assert.equal(ville.paysInfo, null);
  assert.ok(Math.abs(ville.bbox[0] - (13.3889 - RAYON_ETUDE_ETRANGER_DEG / Math.cos((52.517 * Math.PI) / 180))) < 0.0001);

  // Repli Nominatim → Photon quand Nominatim est indisponible.
  const photon = await resoudreTerritoireMonde('Milan', {
    clock: offlineOptions.clock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'nominatim.openstreetmap.org') return failResponse(503);
      if (target.host === 'photon.komoot.io') {
        return jsonResponse({
          type: 'FeatureCollection',
          features: [photonFeature({ name: 'Milan', countrycode: 'IT', lon: 9.19, lat: 45.46, state: 'Lombardie' })],
        });
      }
      throw new Error(`fournisseur inattendu : ${url}`);
    },
  });
  assert.equal(photon.ok, true);
  assert.equal(photon.origine.fournisseur, 'photon');
  assert.equal(photon.origine.paysCode, 'IT');
  assert.deepEqual(photon.origine.tentatives.map((entry) => entry.fournisseur), ['nominatim', 'photon']);
  assert.equal(photon.origine.tentatives[0].ok, false);
  assert.equal(photon.origine.tentatives[1].ok, true);

  // Repli Photon → Open-Meteo.
  const openMeteo = await resoudreTerritoireMonde('Sydney', {
    clock: offlineOptions.clock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'nominatim.openstreetmap.org') return failResponse(503);
      if (target.host === 'photon.komoot.io') return jsonResponse({ type: 'FeatureCollection', features: [] });
      if (target.host === 'geocoding-api.open-meteo.com') {
        return jsonResponse({
          results: [{
            name: 'Sydney', latitude: -33.8679, longitude: 151.2073,
            country_code: 'AU', country: 'Australie', admin1: 'Nouvelle-Galles du Sud',
            feature_code: 'PPLC', population: 4627345,
          }],
        });
      }
      throw new Error(`fournisseur inattendu : ${url}`);
    },
  });
  assert.equal(openMeteo.ok, true);
  assert.equal(openMeteo.origine.fournisseur, 'open-meteo');
  assert.equal(openMeteo.origine.paysCode, 'AU');

  // Repli local Natural Earth quand les trois services en ligne échouent.
  const naturalEarth = await resoudrePaysMonde('Germany', {
    env: assetsEnv(),
    clock: offlineOptions.clock,
    fetchImpl: async () => failResponse(503),
  });
  assert.equal(naturalEarth.ok, true);
  assert.equal(naturalEarth.fournisseur, 'natural-earth');
  assert.equal(naturalEarth.iso3, 'DEU');
  assert.equal(naturalEarth.attempts.length, 4);
  assert.ok(naturalEarth.lat > 47 && naturalEarth.lat < 56 && naturalEarth.lon > 5 && naturalEarth.lon < 16);

  // Pays résolu mais région introuvable : centre du pays explicite et signalé.
  const paysSeul = await resoudreTerritoireMonde('Allemagne — Région inexistante', {
    clock: offlineOptions.clock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'photon.komoot.io' && target.searchParams.get('q') === 'Allemagne') {
        return jsonResponse({
          type: 'FeatureCollection',
          features: [photonFeature({ name: 'Allemagne', countrycode: 'DE', osmValue: 'country', lon: 10.45, lat: 51.1 })],
        });
      }
      if (target.host === 'photon.komoot.io' || target.host === 'nominatim.openstreetmap.org' || target.host === 'geocoding-api.open-meteo.com') {
        return failResponse(503);
      }
      throw new Error(`fournisseur inattendu : ${url}`);
    },
  });
  assert.equal(paysSeul.ok, true);
  assert.equal(paysSeul.origine.forme, 'centre du pays (région non résolue)');
  assert.equal(paysSeul.origine.pays, 'Allemagne');
  assert.equal(paysSeul.origine.paysCode, 'DE');
  assert.match(paysSeul.origine.note, /Région inexistante/);
  assert.ok(paysSeul.origine.tentatives.some((entry) => entry.fournisseur === 'pays' || entry.fournisseur === 'photon'));

  resetGeocodageMondeCaches();
  const introuvable = await resoudreTerritoireMonde('Zzz — Inconnue', offlineOptions);
  assert.equal(introuvable.ok, false);
  assert.ok(introuvable.blocked.fournisseursTestes > 0);
  assert.equal(introuvable.blocked.candidatsTrouves, 0);
});

test('lecture JSON-stat Eurostat et population réelle : NUTS, Nominatim puis Banque mondiale', async () => {
  resetSourcesMondeCaches();
  const eurostat = {
    id: ['freq', 'unit', 'sex', 'age', 'geo', 'time'],
    size: [1, 1, 1, 1, 1, 2],
    dimension: {
      freq: { category: { index: { A: 0 } } },
      unit: { category: { index: { NR: 0 } } },
      sex: { category: { index: { T: 0 } } },
      age: { category: { index: { TOTAL: 0 } } },
      geo: { category: { index: { ITC4: 0 } } },
      time: { category: { index: { 2023: 0, 2024: 1 } } },
    },
    value: { 0: 10000000, 1: 10012054 },
  };
  const lu = lirePopulationEurostat(eurostat);
  assert.deepEqual(lu, { population: 10012054, annee: 2024, geo: 'ITC4' });

  const origineNuts = {
    lat: 45.5, lon: 9.5, pays: 'Italie', paysCode: 'IT', iso3: 'ITA', nuts: 'ITC4',
    region: 'Lombardie', fournisseur: 'nominatim', endpoint: 'https://nominatim.test',
  };
  let callsEurostat = 0;
  const parNuts = await populationMonde(origineNuts, {
    fetchImpl: async (url) => {
      callsEurostat += 1;
      const target = new URL(url);
      assert.equal(target.host, 'ec.europa.eu');
      assert.equal(target.searchParams.get('geo'), 'ITC4');
      return jsonResponse(eurostat);
    },
  });
  assert.equal(parNuts.ok, true);
  assert.equal(callsEurostat, 1);
  assert.equal(parNuts.feature.properties.population, 10012054);
  assert.equal(parNuts.feature.properties.annee, 2024);
  assert.match(parNuts.meta.source.name, /Eurostat/);
  assert.match(parNuts.meta.note, /NUTS ITC4/);

  resetSourcesMondeCaches();
  let appelsNominatim = 0;
  const parOsm = await populationMonde({
    ...origineNuts, nuts: null, population: 1271709,
  }, {
    fetchImpl: async () => {
      appelsNominatim += 1;
      throw new Error('ne doit pas être appelé');
    },
  });
  assert.equal(parOsm.ok, true);
  assert.equal(appelsNominatim, 0);
  assert.equal(parOsm.feature.properties.population, 1271709);
  assert.match(parOsm.meta.source.name, /Nominatim/);

  resetSourcesMondeCaches();
  const urlsBanque = [];
  const parBanque = await populationMonde({
    ...origineNuts, nuts: null, population: null,
  }, {
    fetchImpl: async (url, init) => {
      const target = new URL(url);
      urlsBanque.push(target.pathname + target.search);
      assert.equal(init.method, 'GET');
      if (target.pathname === '/v2/country/IT') {
        return jsonResponse([{ page: 1 }, [{
          id: 'ITA', iso2Code: 'IT', name: 'Italy', capitalCity: 'Rome',
          latitude: '41.9', longitude: '12.5', region: { value: 'Europe' }, incomeLevel: { value: 'High income' },
        }]]);
      }
      if (target.pathname === '/v2/country/ITA/indicator/SP.POP.TOTL') {
        return jsonResponse([{ page: 1 }, [{ date: '2024', value: 58989749 }]]);
      }
      throw new Error(`URL banque inattendue : ${url}`);
    },
  });
  assert.equal(parBanque.ok, true);
  assert.equal(parBanque.feature.properties.population, 58989749);
  assert.equal(parBanque.feature.properties.portee, 'pays (Banque mondiale)');
  assert.match(parBanque.meta.source.name, /Banque mondiale/);
  assert.match(parBanque.meta.note, /Population nationale du pays/);
  assert.ok(urlsBanque.some((entry) => entry.startsWith('/v2/country/ITA/indicator/SP.POP.TOTL')));
});

test('comptages OSM, risques Open-Meteo et avis TED : repli, seuils et blocage chiffré', async () => {
  assert.equal(endpointDreselPourBbox([8.9, 48.4, 9.1, 48.6]), 'https://ovp.dresel.systems/api/interpreter');
  assert.equal(endpointDreselPourBbox([-74.1, 40.7, -73.95, 40.75]), 'https://ovp.dresel.systems/api-na/interpreter');
  assert.equal(endpointDreselPourBbox([-46.65, -23.56, -46.63, -23.54]), 'https://ovp.dresel.systems/api-sa/interpreter');
  assert.equal(endpointDreselPourBbox([151.2, -33.87, 151.22, -33.85]), 'https://ovp.dresel.systems/api-oc/interpreter');
  assert.equal(endpointDreselPourBbox([-150, -60, -140, -50]), null);
  assert.equal(endpointsOverpassPourBbox([8.9, 48.4, 9.1, 48.6])[0], 'https://ovp.dresel.systems/api/interpreter');
  assert.ok(endpointsOverpassPourBbox([-150, -60, -140, -50]).includes(OVERPASS_VK_ENDPOINT));

  resetSourcesMondeCaches();
  const overpass = await comptesOsmMonde([8.9, 48.4, 9.1, 48.6], {
    overpassEndpoints: ['https://premier.test/api/interpreter', 'https://second.test/api/interpreter'],
    fetchImpl: async (url, init) => {
      const target = new URL(url);
      assert.equal(init.method, 'POST');
      const params = new URLSearchParams(String(init.body || ''));
      const query = params.get('data') || '';
      assert.match(query, /out count/);
      assert.ok(query.includes('48.4,8.9,48.6,9.1'));
      if (target.host === 'premier.test') return failResponse(504);
      if (target.host === 'second.test') {
        return jsonResponse({
          osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
          elements: [
            { type: 'count', tags: { total: '42' } },
            { type: 'count', tags: { total: '99' } },
            { type: 'count', tags: { total: '17' } },
          ],
        });
      }
      throw new Error(`Overpass inattendu : ${url}`);
    },
  });
  assert.equal(overpass.ok, true);
  assert.equal(overpass.affaires, 42);
  assert.equal(overpass.adresses, 99);
  assert.equal(overpass.routes, 17);
  assert.equal(overpass.endpoint, 'https://second.test/api/interpreter');
  assert.equal(overpass.attempts.length, 2);
  assert.equal(overpass.attempts[0].ok, false);

  resetSourcesMondeCaches();
  const risques = await risquesOpenMeteo({ lat: 45.5, lon: 9.5 }, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'api.open-meteo.com') {
        return jsonResponse({ current: { temperature_2m: 36.5, precipitation: 2, wind_speed_10m: 20, time: '2026-12-17T09:00' } });
      }
      if (target.host === 'air-quality-api.open-meteo.com') {
        return jsonResponse({ current: { pm2_5: 20, pm10: 50, nitrogen_dioxide: 12, ozone: 40, time: '2026-12-17T09:00' } });
      }
      throw new Error(`Open-Meteo inattendu : ${url}`);
    },
  });
  assert.equal(risques.ok, true);
  assert.equal(risques.feature.properties.risques, 3);
  assert.equal(risques.feature.properties.signaux, 'pm2_5>15 | pm10>45 | temperature_extreme');
  assert.equal(risques.meta.seuils.pm2_5_ug_m3, SEUILS_RISQUES_OPEN_METEO.pm2_5_ug_m3);

  resetSourcesMondeCaches();
  const risquesBloques = await risquesOpenMeteo({ lat: 1, lon: 2 }, { fetchImpl: async () => failResponse(503) });
  assert.equal(risquesBloques.ok, false);
  assert.match(risquesBloques.blocked.reason, /Mesures Open-Meteo indisponibles/);

  resetSourcesMondeCaches();
  let tedBody = null;
  const ted = await avisTedMonde({
    lat: 45.5, lon: 9.5, pays: 'Italie', paysCode: 'IT', iso3: 'ITA',
  }, {
    clock: offlineOptions.clock,
    fetchImpl: async (url, init) => {
      const target = new URL(url);
      if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/IT') {
        return jsonResponse([{ page: 1 }, [{ id: 'ITA', iso2Code: 'IT', name: 'Italy' }]]);
      }
      if (target.host === 'api.ted.europa.eu') {
        assert.equal(init.method, 'POST');
        tedBody = JSON.parse(String(init.body));
        return jsonResponse({ totalNoticeCount: 72243, notices: [], timedOut: false });
      }
      throw new Error(`TED inattendu : ${url}`);
    },
  });
  assert.equal(ted.ok, true);
  assert.equal(ted.feature.properties.nbval, 72243);
  assert.equal(ted.meta.iso3, 'ITA');
  assert.equal(ted.meta.periodFrom, '20251217');
  assert.equal(tedBody.query, 'buyer-country = ITA AND publication-date >= 20251217');
  assert.equal(tedBody.limit, 1);

  resetSourcesMondeCaches();
  const tedVide = await avisTedMonde({ pays: 'Australie', paysCode: 'AU', iso3: 'AUS' }, {
    clock: offlineOptions.clock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'api.worldbank.org') {
        return jsonResponse([{ page: 1 }, [{ id: 'AUS', iso2Code: 'AU', name: 'Australia' }]]);
      }
      if (target.host === 'api.ted.europa.eu') return jsonResponse({ totalNoticeCount: 0, notices: [], timedOut: false });
      throw new Error(`TED inattendu : ${url}`);
    },
  });
  assert.equal(tedVide.ok, false);
  assert.match(tedVide.blocked.reason, /Aucun avis TED publié pour AUS/);
});

test('collecte étrangère : couches réelles par pays et blocage nommé des couches sans source mondiale', async () => {
  resetSourcesMondeCaches();
  const origine = {
    lat: 45.5, lon: 9.5, pays: 'Italie', paysCode: 'IT', iso3: 'ITA',
    region: 'Lombardie', population: 500000, fournisseur: 'nominatim',
    forme: 'point de la ville ou de la région',
  };
  const collecte = await collecterDonneesMonde({
    origine,
    bbox: [9.34, 45.4, 9.66, 45.6],
    recipe: {
      couches: ['population', 'entreprises', 'georisques', 'dvf'],
      wfs: ['roads'],
      zones: ['marches-publics-boamp'],
    },
    env: assetsEnv(),
    options: {
      clock: offlineOptions.clock,
      fetchImpl: async (url, init) => {
        const target = new URL(url);
        if (target.host === 'maps.vk.com' || target.host === 'ovp.dresel.systems') {
          assert.match(decodeURIComponent(String(init.body)), /45\.4,9\.34,45\.6,9\.66/);
          return jsonResponse({
            osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
            elements: [
              { type: 'count', tags: { total: '42' } },
              { type: 'count', tags: { total: '99' } },
              { type: 'count', tags: { total: '17' } },
            ],
          });
        }
        if (target.host === 'api.open-meteo.com') {
          return jsonResponse({ current: { temperature_2m: 15, precipitation: 0, wind_speed_10m: 5, time: '2026-12-17T09:00' } });
        }
        if (target.host === 'air-quality-api.open-meteo.com') {
          return jsonResponse({ current: { pm2_5: 16, pm10: 10, nitrogen_dioxide: 10, ozone: 20, time: '2026-12-17T09:00' } });
        }
        if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/ITA') {
          return jsonResponse([{ page: 1 }, [{ id: 'ITA', iso2Code: 'IT', name: 'Italy' }]]);
        }
        if (target.host === 'api.ted.europa.eu') {
          return jsonResponse({ totalNoticeCount: 123, notices: [], timedOut: false });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(collecte.couches.population.ok, true);
  assert.equal(collecte.couches.population.features[0].properties.population, 500000);
  assert.equal(collecte.couches.entreprises.ok, true);
  assert.equal(collecte.couches.entreprises.features[0].properties.etablissements, 42);
  assert.equal(collecte.couches.georisques.ok, true);
  assert.equal(collecte.couches.georisques.features[0].properties.risques, 1);
  assert.equal(collecte.couches.dvf.ok, false);
  assert.match(collecte.couches.dvf.blocked.reason, /Aucune source mondiale ouverte de ventes immobilières/);
  assert.equal(collecte.wfs.roads.ok, true);
  assert.equal(collecte.wfs.roads.features[0].properties.routes, 17);
  assert.equal(collecte.zones['marches-publics-boamp'].ok, true);
  assert.equal(collecte.zones['marches-publics-boamp'].meta.nbvalTotal, 123);
  assert.deepEqual(collecte.etranger.couchesNonSupportees, ['dvf']);
  assert.ok(collecte.etranger.couchesReelles.includes('entreprises'));
  assert.ok(collecte.etranger.couchesReelles.includes('wfs:roads'));
  assert.ok(collecte.etranger.couchesReelles.includes('zones:marches-publics-boamp'));
  assert.equal(collecte.etranger.iso3, 'ITA');
});

function routeMockFetch({ failGeocode = false, gold } = {}) {
  let calls = 0;
  return async (url, init = {}) => {
    const target = new URL(url);
    if (failGeocode) return failResponse(503);
    if (target.host === 'photon.komoot.io') {
      if (target.searchParams.get('q') === 'Allemagne') {
        return jsonResponse({
          type: 'FeatureCollection',
          features: [photonFeature({ name: 'Allemagne', countrycode: 'DE', osmValue: 'country', lon: 10.45, lat: 51.1 })],
        });
      }
      return failResponse(503);
    }
    if (target.host === 'nominatim.openstreetmap.org') {
      const q = target.searchParams.get('q') || '';
      if (q.includes('Bade-Wurtemberg')) {
        return jsonResponse([nominatimCandidate({
          name: 'Bade-Wurtemberg', lat: 48.53775, lon: 9.041169,
          type: 'state', addresstype: 'state', category: 'boundary',
        })]);
      }
      if (q.includes('Rhénanie-du-Nord-Westphalie')) {
        return jsonResponse([nominatimCandidate({
          name: 'Rhénanie-du-Nord-Westphalie', lat: 51.4789205, lon: 7.5543751,
          type: 'state', addresstype: 'state', category: 'boundary',
        })]);
      }
      return jsonResponse([]);
    }
    if (target.host === 'maps.vk.com' || target.host === 'ovp.dresel.systems') {
      if (gold === 'population') throw new Error('Overpass ne doit pas être appelé pour stress_hydrique');
      calls += 1;
      return jsonResponse({
        osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
        elements: [
          { type: 'count', tags: { total: '3571' } },
          { type: 'count', tags: { total: '63947' } },
          { type: 'count', tags: { total: '54756' } },
        ],
      });
    }
    if (gold === 'population' && target.host === 'api.worldbank.org' && target.pathname === '/v2/country/DE') {
      return jsonResponse([{ page: 1 }, [{
        id: 'DEU', iso2Code: 'DE', name: 'Germany', capitalCity: 'Berlin',
        latitude: '51.1', longitude: '10.4', region: { value: 'Europe' }, incomeLevel: { value: 'High income' },
      }]]);
    }
    if (gold === 'population' && target.host === 'api.worldbank.org' && target.pathname === '/v2/country/DEU/indicator/SP.POP.TOTL') {
      return jsonResponse([{ page: 1 }, [{ date: '2024', value: 83577100 }]]);
    }
    if (gold === 'population' && target.host === 'api.open-meteo.com') {
      return jsonResponse({ current: { temperature_2m: 12, precipitation: 0, wind_speed_10m: 10, time: '2026-12-17T09:00' } });
    }
    if (gold === 'population' && target.host === 'air-quality-api.open-meteo.com') {
      return jsonResponse({ current: { pm2_5: 20, pm10: 50, nitrogen_dioxide: 10, ozone: 20, time: '2026-12-17T09:00' } });
    }
    throw new Error(`URL inattendue : ${url} (${init.method || 'GET'})`);
  };
}

test('route HTTP étrangère : cas réel Allemagne, fiche origine, exports et blocage DVF chiffré', async () => {
  resetCaseCatalogueCache();
  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const env = assetsEnv();
  const fetchImpl = routeMockFetch();
  const options = { fetchImpl, clock: offlineOptions.clock };
  const route = (path, opts = options) => simulationRoute(new Request(`https://sextant.test${path}`), env, opts);

  const response = await route(`${SIMULATION_ROUTE}?cas=ATL-02101`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.statut, 'resultat');
  assert.equal(body.cas.id, 'ATL-02101');
  assert.equal(body.origine.pays, 'Allemagne');
  assert.equal(body.origine.region, 'Bade-Wurtemberg');
  assert.equal(body.origine.forme, 'point de la ville ou de la région');
  assert.equal(body.origine.source, 'OpenStreetMap / Nominatim');
  assert.equal(body.origine.zoneEtude.rayon_deg, RAYON_ETUDE_ETRANGER_DEG);
  assert.equal(body.etranger.pays, 'Allemagne');
  assert.equal(body.etranger.paysCode, 'DE');
  assert.deepEqual(body.etranger.couchesNonSupportees, []);
  assert.ok(body.etranger.couchesReelles.includes('entreprises'));
  assert.ok(body.etranger.couchesReelles.includes('ban'));
  assert.ok(body.etranger.couchesReelles.includes('wfs:roads'));
  assert.equal(body.tableau.lignes[0].metriques.etablissements, 3571);
  assert.equal(body.tableau.lignes[0].metriques.adresses, 63947);
  const roadsSource = body.sources.find((source) => source.couche === 'wfs:roads');
  assert.equal(roadsSource.ok, true);
  assert.equal(roadsSource.objetsLus, 54756);
  assert.equal(roadsSource.endpoint, 'https://ovp.dresel.systems/api/interpreter');
  assert.equal(body.blocages.length, 0);

  const texte = await route(`${SIMULATION_ROUTE}?cas=ATL-02101&format=texte`);
  assert.equal(texte.status, 200);
  const texteBody = await texte.text();
  assert.match(texteBody, /Origine : point de la ville ou de la région · Allemagne · Bade-Wurtemberg/);
  assert.match(texteBody, /3 571|3571/);

  const geojson = await route(`${SIMULATION_ROUTE}?cas=ATL-02101&format=geojson`);
  assert.equal(geojson.status, 200);
  const geojsonBody = await geojson.json();
  assert.equal(geojsonBody.atlas.origine.pays, 'Allemagne');
  assert.equal(geojsonBody.atlas.etranger.forme, 'point de la ville ou de la région');

  const pdf = await route(`${SIMULATION_ROUTE}?cas=ATL-02101&format=pdf`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('Content-Type'), /^application\/pdf/);
  const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
  assert.equal(new TextDecoder('latin1').decode(pdfBytes.slice(0, 5)), '%PDF-');

  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const filtered = await route(`${SIMULATION_ROUTE}?cas=ATL-02101&filtres=activite:boulangerie`);
  assert.equal(filtered.status, 200);
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.etranger.filtres.applique, false);
  assert.equal(filteredBody.etranger.filtres.activite, 'boulangerie');
  assert.equal(filteredBody.filtreNaf, undefined);
  assert.equal(filteredBody.tableau.lignes[0].metriques.etablissements, 3571);

  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const dvf = await route(`${SIMULATION_ROUTE}?cas=ATL-00051`);
  assert.equal(dvf.status, 503);
  const dvfBody = await dvf.json();
  assert.equal(dvfBody.ok, false);
  assert.equal(dvfBody.statut, 'bloque');
  assert.equal(dvfBody.origine.pays, 'Allemagne');
  assert.deepEqual(dvfBody.etranger.couchesNonSupportees, ['dvf']);
  assert.equal(dvfBody.blocages[0].code, 'source_bloquee');
  assert.equal(dvfBody.blocages[0].source, 'zone-flux:dvf');
  assert.match(dvfBody.blocages[0].raison, /Aucune source mondiale ouverte de ventes immobilières/);
  assert.equal(dvfBody.blocages[0].chiffres.objetsLus, 0);

  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const blocked = await route(`${SIMULATION_ROUTE}?cas=ATL-02101`, {
    fetchImpl: routeMockFetch({ failGeocode: true }), clock: offlineOptions.clock,
  });
  assert.equal(blocked.status, 503);
  const blockedBody = await blocked.json();
  assert.equal(blockedBody.ok, false);
  assert.equal(blockedBody.blocages[0].code, 'geocodage_zone_bloque');
  assert.equal(blockedBody.blocages[0].source, 'geocodage-monde');
  assert.match(blockedBody.blocages[0].raison, /Allemagne/);
  assert.equal(blockedBody.blocages[0].chiffres.objetsLus, 0);
  assert.ok(blockedBody.blocages[0].chiffres.fournisseursTestes >= 4);
  assert.ok(blockedBody.blocages[0].chiffres.bytes > 0 || blockedBody.blocages[0].chiffres.pages >= 4);
});

test('route HTTP étrangère : population Banque mondiale et risques Open-Meteo réels', async () => {
  resetCaseCatalogueCache();
  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const env = assetsEnv();
  const response = await simulationRoute(
    new Request(`https://sextant.test${SIMULATION_ROUTE}?cas=ATL-00534`),
    env,
    { fetchImpl: routeMockFetch({ gold: 'population' }), clock: offlineOptions.clock },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.statut, 'resultat');
  assert.equal(body.origine.pays, 'Allemagne');
  assert.equal(body.origine.region, 'Rhénanie-du-Nord-Westphalie');
  assert.equal(body.etranger.paysCode, 'DE');
  assert.equal(body.etranger.iso3, 'DEU');
  assert.ok(body.etranger.couchesReelles.includes('population'));
  assert.ok(body.etranger.couchesReelles.includes('georisques'));
  const ligne = body.tableau.lignes[0];
  assert.equal(ligne.metriques.population, 83577100);
  assert.equal(ligne.metriques.risques, 2);
  const population = body.sources.find((source) => source.couche === 'population');
  assert.match(population.source, /Banque mondiale/);
  assert.match(population.note, /Population nationale du pays/);
  const dangers = body.sources.find((source) => source.couche === 'georisques');
  assert.match(dangers.source, /Open-Meteo/);
});

test('qualité : agrégation par pays et filtre scope=etranger après tirage', async () => {
  const rapport = agregerRapportQualite([
    { id: 'A', type: 't1', scope: 'etranger', pays: 'Italie', statut: 'resultat' },
    { id: 'B', type: 't1', scope: 'etranger', pays: 'Italie', statut: 'bloque', blocages: [{ code: 'source_bloquee', source: 'zone-flux:dvf', raison: 'x', chiffres: { objetsLus: 0 } }] },
    { id: 'C', type: 't2', scope: 'etranger', territoire: 'Suisse — Canton de Vaud', statut: 'resultat' },
    { id: 'D', type: 't2', scope: 'metropole', pays: null, statut: 'resultat' },
  ], { seed: 20261217, scope: 'etranger' });
  assert.equal(rapport.resultats.total, 4);
  assert.equal(rapport.parPays.Italie.total, 2);
  assert.equal(rapport.parPays.Italie.reels, 1);
  assert.equal(rapport.parPays.Italie.bloques, 1);
  assert.equal(rapport.parPays.Italie.tauxReels, 50);
  assert.equal(rapport.parPays.Suisse.total, 1);
  assert.equal(rapport.parPays.Suisse.reels, 1);
  assert.equal(rapport.echantillon.scope, 'etranger');

  resetCaseCatalogueCache();
  const env = assetsEnv();
  const execution = await runSimulationQualite(env, {
    sample: 100,
    seed: 20261217,
    scope: 'etranger',
    concurrence: 4,
    simulationOptions: offlineOptions,
    now: () => new Date('2026-12-17T09:05:00Z'),
  });
  const selection = execution.echantillon.parTerritoireEffectif;
  assert.equal(selection.metropole, 0);
  assert.equal(selection.dom, 0);
  assert.ok(selection.etranger > 0);
  assert.equal(execution.resultats.total, selection.etranger);
  assert.equal(execution.echantillon.taille, selection.etranger);
  assert.equal(execution.echantillon.scope, 'etranger');
  assert.equal(Object.keys(execution.parPays).length > 0, true);
  const totalPays = Object.values(execution.parPays).reduce((sum, row) => sum + row.total, 0);
  assert.equal(totalPays, selection.etranger);
  for (const row of Object.values(execution.parPays)) {
    assert.ok(row.total > 0);
  }
});

test('non-régression France : territoireScope et cas France hors filtre étranger', () => {
  const fr = territoireScope({
    territoire: 'Commune de Paris (75056)',
    territoire_code: 'FR-COM-75056',
    simulation: { parametres: { niveau: 'commune' } },
  });
  assert.equal(fr.scope, 'metropole');
  assert.equal(fr.pays, null);
  const dom = territoireScope({
    territoire: 'Commune de Cayenne (97302)',
    territoire_code: 'FR-COM-97302',
    simulation: { parametres: { niveau: 'commune' } },
  });
  assert.equal(dom.scope, 'dom');
  assert.equal(dom.pays, null);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resetGeocodageMondeCaches,
  resoudreTerritoireMonde,
} from '../src/layers/atlas/geocodageMonde.js';
import {
  ARCGIS_ONLINE_SEARCH_ENDPOINT,
  bboxTerritoireResolu,
  chercherSourcesOfficielles,
  decouvrirPortailsOfficiels,
  resetSourcesMondeCaches,
} from '../src/layers/atlas/sourcesMonde.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const fail = (status = 503) => new Response('indisponible', { status });
const BBOX = [2.3, 48.85, 2.36, 48.88];
const clock = () => Date.UTC(2026, 11, 17, 10, 0);

test('territoire : une localité homonyme cède la place à Wikidata et hérite du portail P8402 parent', async () => {
  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'photon.komoot.io') {
      const q = target.searchParams.get('q') || '';
      if (q === 'Testland') {
        return json({
          type: 'FeatureCollection',
          features: [{
            properties: { name: 'Testland', countrycode: 'ZZ', osm_key: 'place', osm_value: 'country' },
            geometry: { coordinates: [0, 0] },
          }],
        });
      }
      return json({
        type: 'FeatureCollection',
        features: [{
          properties: { name: 'Wimmera', state: 'Queensland', country: 'Australie', osm_key: 'place', osm_value: 'locality' },
          geometry: { coordinates: [150.96, -27.315] },
        }],
      });
    }
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'geocoding-api.open-meteo.com') return json({ results: [] });
    if (target.host === 'www.wikidata.org') {
      const action = target.searchParams.get('action');
      if (action === 'wbsearchentities') {
        return json({ search: [{ id: 'Q999', label: 'Wimmera', description: 'subregion of Victoria, Australia' }] });
      }
      if (action === 'wbgetentities') {
        const ids = String(target.searchParams.get('ids') || '').split('|');
        const entities = {};
        for (const id of ids) {
          if (id === 'Q999') {
            entities[id] = {
              labels: { fr: { value: 'Wimmera' } },
              descriptions: { fr: { value: 'sous-région de Victoria' } },
              claims: {
                P625: [{ mainsnak: { datavalue: { value: { latitude: -37.45, longitude: 142.45 } } } }],
                P17: [{ mainsnak: { datavalue: { value: { id: 'Q100' } } } }],
                P131: [{ mainsnak: { datavalue: { value: { id: 'Q300' } } } }],
              },
            };
          } else if (id === 'Q100') {
            entities[id] = { claims: { P297: [{ mainsnak: { datavalue: { value: 'ZZ' } } }] } };
          } else if (id === 'Q300') {
            entities[id] = {
              labels: { fr: { value: 'Victoria' } },
              claims: { P8402: [{ mainsnak: { datavalue: { value: { id: 'Q400' } } } }] },
            };
          } else if (id === 'Q400') {
            entities[id] = {
              labels: { fr: { value: 'Data VIC' } },
              claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.data.vic.gov.au/' } } }] },
            };
          }
        }
        return json({ entities });
      }
    }
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    return json({});
  };
  const res = await resoudreTerritoireMonde('Testland — Wimmera', { clock, fetchImpl });
  assert.equal(res.ok, true);
  assert.equal(res.origine.fournisseur, 'wikidata');
  assert.equal(res.origine.lat, -37.45);
  assert.equal(res.origine.lon, 142.45);
  assert.equal(res.origine.wikidataId, 'Q999');
  const parent = res.origine.wikidataPortails.find((p) => p.host === 'www.data.vic.gov.au');
  assert.ok(parent, 'le portail P8402 du territoire parent est hérité');
  assert.equal(parent.niveau, 'parent');
  assert.equal(parent.territoireParent, 'Victoria');
  const bbox = await bboxTerritoireResolu(res.origine, res.bbox, { clock, fetchImpl });
  assert.equal(bbox.ok, true);
  assert.deepEqual(bbox.bbox, [142.2, -37.7, 142.7, -37.2]);
});

test('portails : sous-régions P8402 et API CKAN sur sous-domaine discover détectée sans table pays', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  let discoverAppele = false;
  const dataset = {
    title: 'Building Permits',
    name: 'building-permits',
    notes: 'Permis de construire de la région',
    url: 'https://www.data.region.test/dataset/building-permits',
    license_title: 'Open Licence 2.0',
    organization: { title: 'Région Test' },
    resources: [{
      id: 'res-permis', name: 'Permis', format: 'CSV', datastore_active: true,
      url: 'https://www.data.region.test/dataset/building-permits/resource/res-permis',
    }],
  };
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'query.wikidata.org') {
      const q = decodeURIComponent(target.searchParams.get('query') || '');
      if (q.includes('wdt:P131 wd:Q999')) {
        return json({
          results: {
            bindings: [{
              portail: { value: 'http://www.wikidata.org/entity/Q401' },
              portailLabel: { value: 'Portail local' },
              url: { value: 'https://data.locality.test/' },
            }],
          },
        });
      }
      return json({ results: { bindings: [] } });
    }
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'www.data.region.test') {
      return json({ success: false }, 404);
    }
    if (target.host === 'discover.data.region.test') {
      discoverAppele = true;
      if (target.pathname.endsWith('/package_search')) return json({ success: true, result: { count: 1, results: [dataset] } });
      if (target.pathname.endsWith('/datastore_search')) return json({ success: true, result: { total: 5, fields: [{ id: 'lat' }, { id: 'lon' }] } });
      if (target.pathname.endsWith('/datastore_search_sql')) {
        const sql = target.searchParams.get('sql') || '';
        assert.match(sql, /BETWEEN 48\.85 AND 48\.88/);
        return json({ success: true, result: { records: [{ total: 12 }] } });
      }
    }
    if (target.host === 'data.locality.test') return json({ success: false }, 404);
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    return json({});
  };
  const origine = {
    pays: 'Testland', paysCode: 'ZZ', iso3: 'ZZZ', region: 'Région Test',
    wikidataId: 'Q999',
    wikidataPortails: [{ nom: 'Portail vitrine', url: 'https://www.data.region.test/', host: 'www.data.region.test', niveau: 'entite' }],
  };
  const portails = await decouvrirPortailsOfficiels(origine, { clock, fetchImpl });
  const local = portails.portails.find((p) => p.host === 'data.locality.test');
  assert.ok(local, 'le portail P8402 de la sous-région est découvert');
  assert.equal(local.niveau, 'sous-region');
  assert.match(local.origine, /sous-région/);
  const res = await chercherSourcesOfficielles({
    origine, bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Région Test', pays: 'Testland', paysCode: 'ZZ' },
  }, { clock, fetchImpl });
  assert.equal(discoverAppele, true);
  assert.equal(res.resultats.permis?.count, 12);
  assert.match(res.resultats.permis.sourceNom, /Portail vitrine/);
  assert.equal(res.resultats.permis.licence, 'Open Licence 2.0');
});

test('ArcGIS Online : service Feature Service officiel compté exactement dans la bbox avec licence et producteur', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.href.startsWith(ARCGIS_ONLINE_SEARCH_ENDPOINT)) {
      return json({
        results: [{
          id: 'ago-permis',
          title: 'Building Permits - City of Springfield',
          type: 'Feature Service',
          url: 'https://services.springfield.gov/arcgis/rest/services/Permits/FeatureServer/0',
          owner: 'City of Springfield GIS',
          snippet: 'Official building permits issued by City of Springfield',
          licenseInfo: 'CC BY 4.0',
        }],
      });
    }
    if (target.host === 'services.springfield.gov' && target.searchParams.get('f') === 'json' && !target.pathname.endsWith('/query')) {
      return json({ geometryType: 'esriGeometryPoint' });
    }
    if (target.host === 'services.springfield.gov' && target.pathname.endsWith('/query')) {
      return json({ count: 42 });
    }
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    return json({});
  };
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Ontario' },
    bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Ontario', pays: 'Canada', paysCode: 'CA' },
  }, { clock, fetchImpl });
  const officiel = res.resultats.permis;
  assert.equal(officiel?.count, 42);
  assert.equal(officiel.method, 'arcgis_online_query');
  assert.match(officiel.sourceNom, /^ArcGIS Online — Building Permits/);
  assert.match(officiel.sourceUrl, /arcgis\.com\/home\/item\.html\?id=ago-permis/);
  assert.equal(officiel.licence, 'CC BY 4.0');
  assert.match(officiel.origine, /publié par City of Springfield GIS/);
});

test('ArcGIS Online : un service qui répond 403 n’est pas compté et le résultat reste vide', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.href.startsWith(ARCGIS_ONLINE_SEARCH_ENDPOINT)) {
      return json({
        results: [{
          id: 'ago-refuse',
          title: 'Building Permits - City of Example',
          type: 'Feature Service',
          url: 'https://services.example.gov/arcgis/rest/services/Permits/FeatureServer/0',
          owner: 'City of Example GIS',
          snippet: 'Official building permits issued by City of Example',
        }],
      });
    }
    if (target.host === 'services.example.gov') return fail(403);
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    return json({});
  };
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Ontario' },
    bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Ontario', pays: 'Canada', paysCode: 'CA' },
  }, { clock, fetchImpl });
  assert.equal(res.resultats.permis, null);
  assert.equal(res.details.permis.trouve, false);
});

test('Open Data Soft : portail P8402 détecté, jeu de permis compté exactement via in_bbox', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const entry = {
    dataset_id: 'permis-commune',
    metas: {
      default: {
        title: 'Permis de construire',
        description: 'Permis de construire délivrés par la commune de Test',
        keyword: 'permis construction urbanisme',
        license: 'CC BY 4.0',
        publisher: 'Commune de Test',
        domain: 'opendata.region.test',
      },
    },
  };
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'opendata.region.test' && target.pathname === '/api/explore/v2.1/catalog/datasets') {
      if (target.searchParams.get('limit') === '1') return json({ total_count: 1, results: [entry] });
      return json({ total_count: 1, results: [entry] });
    }
    if (target.host === 'opendata.region.test' && target.pathname.endsWith('/datasets/permis-commune')) {
      return json({ fields: [{ name: 'geo_point_2d', type: 'geo_point_2d' }] });
    }
    if (target.host === 'opendata.region.test' && target.pathname.endsWith('/permis-commune/records')) {
      assert.match(target.searchParams.get('where') || '', /in_bbox\(geo_point_2d, 48\.85, 2\.3, 48\.88, 2\.36\)/);
      return json({ results: [{ count: 15 }] });
    }
    if (target.host.endsWith('.region.test') || target.host === 'opendata.region.test') return json({ success: false }, 404);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    return json({});
  };
  const origine = {
    pays: 'Belgique', paysCode: 'BE', iso3: 'BEL', region: 'Région Test', wikidataId: 'Q999',
    wikidataPortails: [{ nom: 'Portail ODS', url: 'https://opendata.region.test/', host: 'opendata.region.test', niveau: 'entite' }],
  };
  const res = await chercherSourcesOfficielles({
    origine, bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Région Test', pays: 'Belgique', paysCode: 'BE' },
  }, { clock, fetchImpl });
  const officiel = res.resultats.permis;
  assert.equal(officiel?.count, 15);
  assert.equal(officiel.method, 'opendatasoft_records_bbox');
  assert.match(officiel.sourceNom, /Open Data Soft — Permis de construire \(opendata\.region\.test\)/);
  assert.equal(officiel.licence, 'CC BY 4.0');
  assert.match(officiel.origine, /publié par Commune de Test/);
  assert.equal(officiel.sourceUrl, 'https://opendata.region.test/explore/dataset/permis-commune/');
});

test('filtres : un cadastre des risques et des régions d’autorisation ne sont pas pris pour des parcelles ou des permis', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const datasets = [
    {
      title: 'Cadastre des risques majeurs routes de transit',
      name: 'cadastre-risques',
      notes: 'Cadastre des risques majeurs',
      url: 'https://data.test.ca/dataset/cadastre-risques',
      license_title: 'Licence Ouverte',
      organization: { title: 'Office fédéral' },
      resources: [{ id: 'res-risques', format: 'CSV', datastore_active: true, url: 'https://data.test.ca/resource/res-risques' }],
    },
    {
      title: 'Cadastre technique du sous-sol (CTSS) - Sonde de chauffage',
      name: 'cadastre-sous-sol',
      notes: 'Sondes géothermiques du sous-sol',
      url: 'https://data.test.ca/dataset/cadastre-sous-sol',
      license_title: 'Licence Ouverte',
      organization: { title: 'Office fédéral' },
      resources: [{ id: 'res-sondes', format: 'CSV', datastore_active: true, url: 'https://data.test.ca/resource/res-sondes' }],
    },
    {
      title: 'Régions de la Direction des Autorisations de Construire',
      name: 'regions-autorisations',
      notes: 'Régions administratives de la direction des autorisations de construire',
      url: 'https://data.test.ca/dataset/regions-autorisations',
      license_title: 'Licence Ouverte',
      organization: { title: 'Direction des autorisations de construire' },
      resources: [{ id: 'res-regions', format: 'CSV', datastore_active: true, url: 'https://data.test.ca/resource/res-regions' }],
    },
  ];
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'data.test.ca' && target.pathname.endsWith('/package_search')) {
      return json({ success: true, result: { count: 3, results: datasets } });
    }
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    return json({});
  };
  const origine = {
    pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Ontario',
    wikidataPortails: [{ nom: 'Portail test', url: 'https://data.test.ca/', host: 'data.test.ca', niveau: 'entite' }],
  };
  const res = await chercherSourcesOfficielles({
    origine, bbox: BBOX, layers: ['cadastre', 'permis'],
    contexte: { region: 'Ontario', pays: 'Canada', paysCode: 'CA' },
  }, { clock, fetchImpl });
  assert.equal(res.resultats.cadastre, null);
  assert.equal(res.resultats.permis, null);
  assert.equal(res.details.cadastre.trouve, false);
  assert.equal(res.details.permis.trouve, false);
});

test('Open Data Soft global : un jeu frontalier sans mention du territoire n’est pas compté dans la bbox', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  let comptageAppele = false;
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'data.opendatasoft.com' && target.pathname.endsWith('/records')) {
      comptageAppele = true;
      return json({ results: [{ count: 9 }] });
    }
    if (target.href.startsWith('https://data.opendatasoft.com/api/explore/v2.1/catalog/datasets')) {
      return json({
        results: [{
          dataset_id: 'buildingref-france-sitadel-demolition@public',
          metas: {
            default: {
              title: "Autorisations d'urbanisme - Permis de démolition (base Sitadel) - Millésimé - France",
              description: 'Permis de démolition publiés en France',
              license: 'Open License v1.0',
              publisher: 'DGALN',
              domain: 'data.opendatasoft.com',
            },
          },
        }],
      });
    }
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    return json({});
  };
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Suisse', paysCode: 'CH', iso3: 'CHE', region: 'Canton de Vaud' },
    bbox: [6.4, 46.3, 6.9, 46.8], layers: ['permis'],
    contexte: { region: 'Canton de Vaud', pays: 'Suisse', paysCode: 'CH' },
  }, { clock, fetchImpl });
  assert.equal(res.resultats.permis, null);
  assert.equal(comptageAppele, false);
});

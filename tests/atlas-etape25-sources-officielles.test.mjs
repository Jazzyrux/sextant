import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ARCGIS_HUB_SEARCH_ENDPOINT,
  OPENDATASOFT_CATALOG_ENDPOINT,
  SOCRATA_DISCOVERY_ENDPOINT,
  chercherSourcesOfficielles,
  resetSourcesMondeCaches,
} from '../src/layers/atlas/sourcesMonde.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const BBOX = [2.3, 48.85, 2.36, 48.88];
const ORIGINE = {
  pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Colombie-Britannique',
};
const CONTEXTE = { region: 'Colombie-Britannique', pays: 'Canada', paysCode: 'CA' };

function mockBase(url) {
  const target = new URL(String(url));
  const host = target.host;
  if (host === 'query.wikidata.org') return new Response('indisponible', { status: 503 });
  if (host === 'data.europa.eu') return json({ result: { results: [] } });
  if (host === 'nominatim.openstreetmap.org') {
    return json([{
      display_name: 'British Columbia, Canada',
      namedetails: { name: 'British Columbia', 'name:en': 'British Columbia', ref: 'BC' },
    }]);
  }
  return null;
}

test('ArcGIS Hub : source officielle spatiale prioritaire, avec titre/URL/licence/producteur', async () => {
  resetSourcesMondeCaches();
  const urls = [];
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      urls.push(target.toString());
      const base = mockBase(url);
      if (base) return base;
      if (target.href.startsWith(ARCGIS_HUB_SEARCH_ENDPOINT)) {
        return json({
          features: [{
            id: 'hub-parcels',
            properties: {
              id: 'hub-parcels',
              title: 'British Columbia Parcels',
              type: 'Feature Service',
              url: 'https://maps.gov.bc.ca/arcgis/rest/services/parcels/MapServer/0',
              source: 'Government of British Columbia',
              license: 'OGL-Canada 2.0',
              description: 'Official parcel boundaries of British Columbia',
            },
          }],
        });
      }
      if (target.host === 'maps.gov.bc.ca' && target.pathname.endsWith('/query')) {
        return json({ count: 123 });
      }
      if (target.host === 'maps.gov.bc.ca' && target.searchParams.get('f') === 'json') {
        return json({ name: 'Parcels', type: 'Feature Layer', geometryType: 'esriGeometryPolygon' });
      }
      if (target.host === 'api.us.socrata.com') return json({ results: [] });
      if (target.host === 'data.opendatasoft.com') return json({ results: [] });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.cadastre;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 123);
  assert.equal(officiel.method, 'arcgis_hub_query');
  assert.equal(officiel.sourceNom, 'ArcGIS Hub — British Columbia Parcels');
  assert.match(officiel.sourceUrl, /arcgis\.com\/home\/item\.html\?id=hub-parcels/);
  assert.equal(officiel.licence, 'OGL-Canada 2.0');
  assert.match(officiel.origine, /publié par Government of British Columbia/);
  assert.equal(res.details.cadastre.trouve, true);
  const requeteHub = urls.find((u) => u.startsWith(ARCGIS_HUB_SEARCH_ENDPOINT) && u.includes('British%20Columbia'));
  assert.ok(requeteHub, 'la requête ArcGIS Hub utilise l’alias local/anglais résolu');
});

test('ArcGIS Hub : un service tabulaire sans géométrie est rejeté (pas de total national)', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['dvf'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      const base = mockBase(url);
      if (base) return base;
      if (target.href.startsWith(ARCGIS_HUB_SEARCH_ENDPOINT)) {
        return json({
          features: [{
            id: 'table-sales',
            properties: {
              id: 'table-sales',
              title: 'Tax System Property Sales (CAMA)',
              type: 'Feature Service',
              url: 'https://maps.example.gov/arcgis/rest/services/Sales/FeatureServer/57',
              source: 'Office of the Chief Financial Officer',
              license: 'CC-BY-4.0',
              description: 'Property sales register table',
            },
          }],
        });
      }
      if (target.host === 'maps.example.gov' && target.pathname.endsWith('/query')) {
        return json({ count: 424547 });
      }
      if (target.host === 'maps.example.gov' && target.searchParams.get('f') === 'json') {
        return json({ name: 'PROPERTY SALES (CAMA)', type: 'Table', capabilities: 'Query' });
      }
      if (target.host === 'api.us.socrata.com') return json({ results: [] });
      if (target.host === 'data.opendatasoft.com') return json({ results: [] });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(res.resultats.dvf, null);
  assert.equal(res.details.dvf.trouve, false);
});

test('Socrata : comptage SODA réel dans la bbox avec licence et producteur', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['permis'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      const base = mockBase(url);
      if (base) return base;
      if (target.href.startsWith(SOCRATA_DISCOVERY_ENDPOINT)) {
        return json({
          results: [{
            resource: { id: 'abcd-1234', name: 'Building Permits', description: 'Issued building permits' },
            metadata: { domain: 'data.example.gov', license: 'Public Domain', attribution: 'City of Example' },
            link: 'https://data.example.gov/d/abcd-1234',
          }],
        });
      }
      if (target.host === 'data.example.gov' && target.pathname === '/api/views/abcd-1234.json') {
        return json({ columns: [{ fieldName: 'latitude' }, { fieldName: 'longitude' }] });
      }
      if (target.host === 'data.example.gov' && target.pathname === '/resource/abcd-1234.json') {
        assert.match(target.searchParams.get('$where') || '', /latitude between 48\.85 and 48\.88/);
        assert.match(target.searchParams.get('$where') || '', /longitude between 2\.3 and 2\.36/);
        return json([{ count: '77' }]);
      }
      if (target.host === 'hub.arcgis.com') return json({ features: [] });
      if (target.host === 'data.opendatasoft.com') return json({ results: [] });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.permis;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 77);
  assert.equal(officiel.method, 'socrata_soda_count_bbox');
  assert.equal(officiel.licence, 'Public Domain');
  assert.match(officiel.origine, /publié par City of Example/);
  assert.equal(officiel.sourceUrl, 'https://data.example.gov/d/abcd-1234');
  assert.equal(officiel.portee, 'bbox du territoire résolu');
});

test('Open Data Soft : comptage in_bbox réel et métadonnées du jeu', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      const base = mockBase(url);
      if (base) return base;
      if (target.host === 'data.opendatasoft.com' && target.pathname.endsWith('/datasets/parcelles-test')) {
        return json({ fields: [{ name: 'geo_point_2d', type: 'geo_point_2d' }] });
      }
      if (target.host === 'data.opendatasoft.com' && target.pathname.endsWith('/parcelles-test/records')) {
        assert.match(target.searchParams.get('where') || '', /in_bbox\(geo_point_2d, 48\.85, 2\.3, 48\.88, 2\.36\)/);
        return json({ results: [{ count: 42 }] });
      }
      if (target.href.startsWith(OPENDATASOFT_CATALOG_ENDPOINT)) {
        return json({
          results: [{
            dataset_id: 'parcelles-test',
            metas: {
              default: {
                title: 'Cadastre officiel de la Colombie-Britannique',
                description: 'Parcelles cadastrales officielles de la Colombie-Britannique',
                license: 'Licence Ouverte 2.0',
                publisher: 'Ville de Test',
                domain: 'data.opendatasoft.com',
              },
            },
          }],
        });
      }
      if (target.host === 'hub.arcgis.com') return json({ features: [] });
      if (target.host === 'api.us.socrata.com') return json({ results: [] });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.cadastre;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 42);
  assert.equal(officiel.method, 'opendatasoft_records_bbox');
  assert.equal(officiel.licence, 'Licence Ouverte 2.0');
  assert.match(officiel.origine, /publié par Ville de Test/);
  assert.equal(res.details.cadastre.trouve, true);
});

test('CKAN : ressource CSV officielle comptée par lignes dans la bbox', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      if (target.host === 'query.wikidata.org') {
        return json({
          results: { bindings: [{ portailLabel: { value: 'Portail ouvert de Testland' }, url: { value: 'https://portail.test/' } }] },
        });
      }
      if (target.host === 'portail.test' && target.pathname === '/api/3/action/package_search') {
        return json({
          success: true,
          result: {
            count: 1,
            results: [{
              title: 'Cadastre officiel de Testland',
              name: 'cadastre-testland',
              notes: 'Parcelles cadastrales officielles',
              license_title: 'Licence Ouverte 2.0',
              organization: { title: 'Direction du cadastre' },
              resources: [{
                id: 'csv-parcelles', name: 'Parcelles CSV', format: 'CSV',
                url: 'https://portail.test/data/parcelles.csv', datastore_active: false,
              }],
            }],
          },
        });
      }
      if (target.host === 'portail.test' && target.pathname === '/data/parcelles.csv') {
        return new Response('id,latitude,longitude\n1,48.86,2.33\n2,49.0,2.33\n3,48.87,2.34\n', { status: 200 });
      }
      if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
      if (target.host === 'nominatim.openstreetmap.org') return mockBase(url);
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.cadastre;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 2);
  assert.equal(officiel.method, 'csv_lignes_bbox');
  assert.equal(officiel.licence, 'Licence Ouverte 2.0');
  assert.match(officiel.sourceNom, /Portail officiel Portail ouvert de Testland \(CKAN\)/);
});

test('data.europa : distribution ArcGIS /query normalisée, titre localisé unique et licence lisible', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      if (target.host === 'data.europa.eu') {
        return json({
          result: {
            results: [{
              id: 'europa-parcels',
              title: { fr: 'Parcelles cadastrales de Colombie-Britannique', en: 'Cadastral Parcels of British Columbia' },
              description: { en: 'Official cadastral parcels' },
              publisher: { name: 'Government of British Columbia' },
              country: { label: 'Canada' },
              catalog: { title: ['data.gov.ca'] },
              page: 'https://open.canada.ca/dataset/parcels',
              distributions: [{
                access_url: ['https://geo.example.gov/arcgis/rest/services/Parcels/MapServer/3/query?where=1=1&outFields=*&f=json'],
                format: {},
                license: { label: 'https://creativecommons.org/licenses/by/4.0/' },
              }],
            }],
          },
        });
      }
      const base = mockBase(url);
      if (base) return base;
      if (target.host === 'geo.example.gov' && target.pathname.endsWith('/query')) {
        return json({ count: 321 });
      }
      if (target.host === 'geo.example.gov' && target.searchParams.get('f') === 'json') {
        return json({ name: 'Parcels', type: 'Feature Layer', geometryType: 'esriGeometryPolygon' });
      }
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.cadastre;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 321);
  assert.equal(officiel.method, 'arcgis_rest_query');
  assert.equal(officiel.sourceNom, 'data.europa.eu — Parcelles cadastrales de Colombie-Britannique (data.gov.ca)');
  assert.equal(officiel.licence, 'CC BY 4.0');
  assert.equal(officiel.sourceUrl, 'https://open.canada.ca/dataset/parcels');
  assert.match(officiel.origine, /publié par Government of British Columbia/);
});

test('WFS : type de FeatureType retenu depuis GetCapabilities et comptage hits dans la bbox', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      if (target.host === 'data.europa.eu') {
        return json({
          result: {
            results: [{
              id: 'europa-wfs',
              title: { en: 'Cadastral Parcels WFS' },
              description: { en: 'Official cadastral parcels' },
              publisher: { name: 'Cadastre Office' },
              page: 'https://open.canada.ca/dataset/parcels-wfs',
              distributions: [{
                access_url: ['https://wfs.example.gov/wfs?service=WFS&request=GetCapabilities'],
                format: { id: 'WFS' },
              }],
            }],
          },
        });
      }
      const base = mockBase(url);
      if (base) return base;
      if (target.host === 'wfs.example.gov' && /GetCapabilities/i.test(target.searchParams.get('request') || '')) {
        return new Response('<WFS_Capabilities><Operations><Name>GetFeature</Name></Operations><FeatureType><Name>inspire:cadastralparcel</Name></FeatureType><Operations><Name>DescribeFeatureType</Name></Operations></WFS_Capabilities>', { status: 200 });
      }
      if (target.host === 'wfs.example.gov' && /GetFeature/i.test(target.searchParams.get('request') || '')) {
        assert.equal(target.searchParams.get('typeNames'), 'inspire:cadastralparcel');
        assert.match(target.searchParams.get('bbox') || '', /^2\.3,48\.85,2\.36,48\.88,EPSG:4326$/);
        return json({ numberMatched: 55 });
      }
      throw new Error(`source inattendue : ${url}`);
    },
  });
  const officiel = res.resultats.cadastre;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 55);
  assert.equal(officiel.method, 'wfs_getfeature_hits');
});

test('filtre officiel : un jeu « demo » ou « sample » est écarté', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: ORIGINE, bbox: BBOX, layers: ['cadastre'], contexte: CONTEXTE,
  }, {
    fetchImpl: async (url) => {
      const target = new URL(String(url));
      const base = mockBase(url);
      if (base) return base;
      if (target.href.startsWith(ARCGIS_HUB_SEARCH_ENDPOINT)) {
        return json({
          features: [{
            id: 'demo-parcels',
            properties: {
              id: 'demo-parcels',
              title: 'Land Administration Parcels _demo',
              type: 'Feature Service',
              url: 'https://maps.example.gov/arcgis/rest/services/demo/FeatureServer/0',
              source: 'Esri Nederland',
              description: 'Parcels demo',
            },
          }],
        });
      }
      if (target.host === 'api.us.socrata.com') return json({ results: [] });
      if (target.host === 'data.opendatasoft.com') return json({ results: [] });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(res.resultats.cadastre, null);
});

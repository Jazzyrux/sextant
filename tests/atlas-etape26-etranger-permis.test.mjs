import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resetGeocodageMondeCaches,
  resoudreTerritoireMonde,
} from '../src/layers/atlas/geocodageMonde.js';
import {
  bboxTerritoireResolu,
  chercherSourcesOfficielles,
  collecterDonneesMonde,
  decouvrirPortailsOfficiels,
  resetSourcesMondeCaches,
} from '../src/layers/atlas/sourcesMonde.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const fail = (status = 503) => new Response('indisponible', { status });
const clock = () => Date.UTC(2026, 11, 17, 10, 0);
const BBOX = [2.3, 48.85, 2.36, 48.88];

function photonPays(nom, code) {
  return json({
    type: 'FeatureCollection',
    features: [{
      properties: { name: nom, countrycode: code, osm_key: 'place', osm_value: 'country' },
      geometry: { coordinates: [0, 0] },
    }],
  });
}

function wikidataMock({ regionId = 'Q999', regionLabel = 'Région Test', lat = 10, lon = 20, portalUrl = 'https://portail-region.test/', countryCode = 'ZZ' } = {}) {
  return (url) => {
    const target = new URL(String(url));
    if (target.host !== 'www.wikidata.org') return null;
    const action = target.searchParams.get('action');
    if (action === 'wbsearchentities') {
      return json({ search: [{ id: regionId, label: regionLabel, description: 'région administrative' }] });
    }
    if (action === 'wbgetentities') {
      const ids = String(target.searchParams.get('ids') || '').split('|');
      const entities = {};
      for (const id of ids) {
        if (id === regionId) {
          entities[id] = {
            labels: { fr: { value: regionLabel } },
            descriptions: { fr: { value: 'région administrative' } },
            claims: {
              P625: [{ mainsnak: { datavalue: { value: { latitude: lat, longitude: lon } } } }],
              P17: [{ mainsnak: { datavalue: { value: { id: 'Q100' } } } }],
              P8402: [{ mainsnak: { datavalue: { value: { id: 'Q200' } } } }],
            },
          };
        } else if (id === 'Q100') {
          entities[id] = { claims: { P297: [{ mainsnak: { datavalue: { value: countryCode } } }] } };
        } else if (id === 'Q200') {
          entities[id] = {
            labels: { fr: { value: 'Portail régional' } },
            claims: { P856: [{ mainsnak: { datavalue: { value: portalUrl } } }] },
          };
        }
      }
      return json({ entities });
    }
    return json({});
  };
}

test('territoire régional : Wikidata P625/P8402 prend le relais quand Nominatim renvoie un lieu-dit', async () => {
  resetGeocodageMondeCaches();
  resetSourcesMondeCaches();
  const wikidata = wikidataMock({ regionLabel: 'Wimmera', lat: -37.45, lon: 142.45, portalUrl: 'https://data.region.test/' });
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'photon.komoot.io') {
      if (target.searchParams.get('q') === 'Testland') return photonPays('Testland', 'ZZ');
      return json({ type: 'FeatureCollection', features: [] });
    }
    if (target.host === 'nominatim.openstreetmap.org') {
      return json([{
        display_name: 'Wimmera, Kumbarilla, Queensland, Australie',
        type: 'farm',
        addresstype: 'farm',
        lat: '-27.31',
        lon: '150.96',
        boundingbox: ['-27.33', '-27.30', '150.95', '150.98'],
      }]);
    }
    if (target.host === 'geocoding-api.open-meteo.com') return json({ results: [] });
    const wd = wikidata(url);
    if (wd) return wd;
    throw new Error(`source inattendue : ${url}`);
  };
  const res = await resoudreTerritoireMonde('Testland — Wimmera', { clock, fetchImpl });
  assert.equal(res.ok, true);
  assert.equal(res.origine.fournisseur, 'wikidata');
  assert.equal(res.origine.lat, -37.45);
  assert.equal(res.origine.lon, 142.45);
  assert.equal(res.origine.wikidataId, 'Q999');
  assert.equal(res.origine.wikidataPortails[0].url, 'https://data.region.test/');

  const bbox = await bboxTerritoireResolu(res.origine, res.bbox, { clock, fetchImpl });
  assert.equal(bbox.ok, true);
  assert.deepEqual(bbox.bbox, [142.2, -37.7, 142.7, -37.2]);
  assert.match(bbox.source, /Wikidata/);
});

test('portails régionaux : Wikidata P8402 régional ajouté aux portails et CKAN sous-national interrogé', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const wikidata = wikidataMock({ regionLabel: 'Ontario', lat: 50, lon: -85, portalUrl: 'https://data.ontario.ca/', countryCode: 'CA' });
  const dataset = {
    title: 'Autorisation de construire - Dossier',
    name: 'autorisation-construire',
    notes: 'Demandes de permis de construire publiées par le canton',
    url: 'https://data.ontario.ca/dataset/autorisation-construire',
    license_title: 'Licence Ouverte 2.0',
    organization: { title: 'Gouvernement de l Ontario' },
    resources: [{
      id: 'res-permis',
      name: 'Dossiers (datastore)',
      format: 'CSV',
      url: 'https://data.ontario.ca/dataset/autorisation-construire/resource/res-permis',
      datastore_active: true,
    }],
  };
  const appels = [];
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    appels.push(target);
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') return wikidata(url);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'data.ontario.ca' && target.pathname === '/api/3/action/package_search') {
      return json({ success: true, result: { count: 1, results: [dataset] } });
    }
    if (target.host === 'data.ontario.ca' && target.pathname === '/api/3/action/datastore_search') {
      return json({ success: true, result: { total: 100, fields: [{ id: 'lat' }, { id: 'lon' }] } });
    }
    if (target.host === 'data.ontario.ca' && target.pathname === '/api/3/action/datastore_search_sql') {
      const sql = target.searchParams.get('sql') || '';
      assert.match(sql, /BETWEEN 48\.85 AND 48\.88/);
      return json({ success: true, result: { records: [{ total: 7 }] } });
    }
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    throw new Error(`source inattendue : ${url}`);
  };
  const origine = { pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Ontario' };
  const portails = await decouvrirPortailsOfficiels(origine, { clock, fetchImpl });
  assert.ok(portails.portails.some((p) => p.host === 'data.ontario.ca'));
  assert.ok(portails.portails.some((p) => p.origine.includes('portail régional')));

  const res = await chercherSourcesOfficielles({
    origine, bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Ontario', pays: 'Canada', paysCode: 'CA' },
  }, { clock, fetchImpl });
  const officiel = res.resultats.permis;
  assert.equal(officiel.type, 'officielle');
  assert.equal(officiel.count, 7);
  assert.equal(officiel.method, 'ckan_datastore_sql');
  assert.match(officiel.sourceNom, /Portail régional/);
  assert.equal(officiel.licence, 'Licence Ouverte 2.0');
  assert.match(officiel.origine, /Gouvernement de l Ontario/);
  assert.match(officiel.origine, /data\.ontario\.ca/);
  assert.equal(res.details.permis.trouve, true);
  assert.ok(appels.some((u) => u.host === 'data.ontario.ca' && u.pathname === '/api/3/action/package_search'));
});

test('blocage permis chiffré : les portails régionaux tentés sont nommés dans la raison', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const wikidata = wikidataMock({ regionLabel: 'Ontario', lat: 50, lon: -85, portalUrl: 'https://data.ontario.ca/', countryCode: 'CA' });
  const collecte = await collecterDonneesMonde({
    origine: { lat: 50, lon: -85, pays: 'Canada', paysCode: 'CA', iso3: 'CAN', region: 'Ontario', fournisseur: 'nominatim', label: 'Ontario, Canada' },
    bbox: BBOX,
    recipe: { couches: ['permis'], primitives: ['maille'], wfs: [], zones: [] },
    options: {
      clock,
      decouverteOfficielle: true,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url) => {
        const target = new URL(String(url));
        if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
        if (target.host === 'www.wikidata.org') return wikidata(url);
        if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
        if (target.host === 'nominatim.openstreetmap.org') return json([]);
        if (target.host === 'data.ontario.ca') return json({ success: true, result: { count: 0, results: [] } });
        if (target.host === 'api.us.socrata.com') return json({ results: [] });
        if (target.host === 'data.opendatasoft.com') return json({ results: [] });
        if (target.host === 'hub.arcgis.com') return json({ features: [] });
        if (target.host === 'osm.test') return json({ elements: [{ type: 'count', tags: { total: '0' } }] });
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(collecte.couches.permis.ok, false);
  const raison = collecte.couches.permis.blocked.reason;
  assert.match(raison, /Portail régional/);
  assert.match(raison, /0 objet OSM/);
  assert.equal(collecte.couches.permis.blocked.objectsRead, 0);
});

test('portails régionaux : le cache est isolé par région (Ontario ne masque pas la Colombie-Britannique)', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (target.host === 'www.wikidata.org') {
      const action = target.searchParams.get('action');
      if (action === 'wbsearchentities') {
        const q = target.searchParams.get('search') || '';
        if (/Colombie/i.test(q)) return json({ search: [{ id: 'Q2', label: 'Colombie-Britannique', description: 'province du Canada' }] });
        return json({ search: [{ id: 'Q1', label: 'Ontario', description: 'province du Canada' }] });
      }
      if (action === 'wbgetentities') {
        const ids = String(target.searchParams.get('ids') || '').split('|');
        const entities = {};
        for (const id of ids) {
          if (id === 'Q1') entities[id] = { labels: { fr: { value: 'Ontario' } }, claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 50, longitude: -85 } } } }], P17: [{ mainsnak: { datavalue: { value: { id: 'Q100' } } } }], P8402: [{ mainsnak: { datavalue: { value: { id: 'Q200' } } } }] } };
          if (id === 'Q2') entities[id] = { labels: { fr: { value: 'Colombie-Britannique' } }, claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 54.5, longitude: -124.5 } } } }], P17: [{ mainsnak: { datavalue: { value: { id: 'Q100' } } } }], P8402: [{ mainsnak: { datavalue: { value: { id: 'Q201' } } } }] } };
          if (id === 'Q100') entities[id] = { claims: { P297: [{ mainsnak: { datavalue: { value: 'CA' } } }] } };
          if (id === 'Q200') entities[id] = { labels: { fr: { value: 'Open Data Ontario' } }, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://data.ontario.ca/' } } }] } };
          if (id === 'Q201') entities[id] = { labels: { fr: { value: 'B.C. Open Data' } }, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www2.gov.bc.ca/open-data' } } }] } };
        }
        return json({ entities });
      }
    }
    throw new Error(`source inattendue : ${url}`);
  };
  const ontario = await decouvrirPortailsOfficiels({ pays: 'Canada', paysCode: 'CA', region: 'Ontario' }, { clock, fetchImpl });
  assert.ok(ontario.portails.some((p) => p.host === 'data.ontario.ca'));
  const bc = await decouvrirPortailsOfficiels({ pays: 'Canada', paysCode: 'CA', region: 'Colombie-Britannique' }, { clock, fetchImpl });
  assert.ok(bc.portails.some((p) => p.host === 'www2.gov.bc.ca'));
  assert.ok(!bc.portails.some((p) => p.host === 'data.ontario.ca'));
});

test('permis : un registre d’autorités d’urbanisme n’est pas compté comme permis de construire', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const dataset = {
    title: 'Planning Act approval authority: municipalities and planning boards',
    name: 'planning-act-approval-authority',
    notes: 'Ontario planning applications and approval authority contact list',
    url: 'https://data.ontario.ca/dataset/planning-act-approval-authority',
    license_title: 'Open Government Licence',
    organization: { title: 'Government of Ontario' },
    resources: [{ id: 'res-autorites', name: 'Autorités', format: 'CSV', url: 'https://data.ontario.ca/dataset/planning-act-approval-authority/resource/res-autorites', datastore_active: true }],
  };
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'query.wikidata.org') return fail(503);
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'data.ontario.ca' && target.pathname === '/api/3/action/package_search') return json({ success: true, result: { count: 1, results: [dataset] } });
    if (target.host === 'data.ontario.ca' && target.pathname === '/api/3/action/datastore_search') return json({ success: true, result: { total: 444, fields: [{ id: 'id' }] } });
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    throw new Error(`source inattendue : ${url}`);
  };
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Canada', paysCode: 'CA', region: 'Ontario' },
    bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Ontario', pays: 'Canada', paysCode: 'CA' },
  }, { clock, fetchImpl });
  assert.equal(res.resultats.permis, null);
  assert.equal(res.details.permis.trouve, false);
});

test('synonymes permis multilingues : aucune source officielle hors sujet ne compte dans la bbox', async () => {
  resetSourcesMondeCaches();
  resetGeocodageMondeCaches();
  const fetchImpl = async (url) => {
    const target = new URL(String(url));
    if (target.host === 'query.wikidata.org') return fail(503);
    if (target.host === 'www.wikidata.org') return fail(503);
    if (target.host === 'data.europa.eu') return json({ result: { results: [] } });
    if (target.host === 'nominatim.openstreetmap.org') return json([]);
    if (target.host === 'api.us.socrata.com') return json({ results: [] });
    if (target.host === 'data.opendatasoft.com') return json({ results: [] });
    if (target.host === 'hub.arcgis.com') return json({ features: [] });
    throw new Error(`source inattendue : ${url}`);
  };
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Suisse', paysCode: 'CH', region: 'Vaud' },
    bbox: BBOX, layers: ['permis'],
    contexte: { region: 'Vaud', pays: 'Suisse', paysCode: 'CH' },
  }, { clock, fetchImpl });
  assert.equal(res.resultats.permis, null);
  assert.equal(res.details.permis.trouve, false);
});

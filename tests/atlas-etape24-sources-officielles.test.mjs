import assert from 'node:assert/strict';
import test from 'node:test';

import { SIMULATION_TYPES } from '../src/layers/atlas/simulationEngine.js';
import { agregerRapportQualite } from '../src/layers/atlas/simulationQualite.js';
import {
  WIKIDATA_SPARQL_ENDPOINT,
  bboxTerritoireResolu,
  chercherSourcesOfficielles,
  collecterDonneesMonde,
  decouvrirPortailsOfficiels,
  resetSourcesMondeCaches,
} from '../src/layers/atlas/sourcesMonde.js';

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const failResponse = (status = 503) => new Response('indisponible', { status });
const offlineClock = () => Date.UTC(2026, 11, 17, 10, 0);
const BBOX = [2.3, 48.85, 2.36, 48.88];
const CENTRE = { lat: 48.865, lon: 2.33 };

function wikidataPortalResponse(url = 'https://portail.test/') {
  return jsonResponse({
    results: {
      bindings: [{
        portailLabel: { value: 'Portail ouvert de Testland' },
        url: { value: url },
      }],
    },
  });
}

function datasetCkan() {
  return {
    title: 'Cadastre officiel de Testland',
    name: 'cadastre-officiel',
    notes: 'Parcelles cadastrales officielles',
    url: 'https://portail.test/dataset/cadastre-officiel',
    license_title: 'Licence Ouverte 2.0',
    organization: { title: 'Direction du cadastre de Testland' },
    resources: [{
      id: 'res-cadastre',
      name: 'Parcelles (datastore)',
      format: 'CSV',
      url: 'https://portail.test/dataset/cadastre-officiel/resource/res-cadastre',
      datastore_active: true,
    }],
  };
}

test('découverte des portails officiels : Wikidata P8402 uniquement, aucune table pays', async () => {
  resetSourcesMondeCaches();
  const urls = [];
  const resultat = await decouvrirPortailsOfficiels({ pays: 'Testland', paysCode: 'ZZ' }, {
    fetchImpl: async (url) => {
      urls.push(String(url));
      return wikidataPortalResponse();
    },
  });
  assert.equal(resultat.ok, true);
  assert.match(urls[0], /^https:\/\/query\.wikidata\.org\/sparql/);
  const query = decodeURIComponent(urls[0].split('query=')[1]);
  assert.match(query, /P297 "ZZ"/);
  assert.match(query, /P8402/);
  assert.equal(resultat.portails[0].nom, 'Portail ouvert de Testland');
  assert.equal(resultat.portails[0].url, 'https://portail.test/');
  assert.ok(resultat.portails.some((portail) => portail.type === 'dcat' && portail.host === 'data.europa.eu'));
  assert.equal(WIKIDATA_SPARQL_ENDPOINT, 'https://query.wikidata.org/sparql');
});

test('source officielle prioritaire : CKAN + datastore spatial, source/URL/licence/origine dans la fiche', async () => {
  resetSourcesMondeCaches();
  const appels = [];
  const collecte = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'Testland', paysCode: 'ZZ', iso3: 'ZZZ', region: 'Capitale', fournisseur: 'nominatim', label: 'Capitale, Testland' },
    bbox: BBOX,
    recipe: { couches: ['cadastre'], primitives: ['maille'], wfs: [], zones: [] },
    options: {
      clock: offlineClock,
      decouverteOfficielle: true,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        const target = new URL(url);
        appels.push(target);
        if (target.host === 'query.wikidata.org') return wikidataPortalResponse();
        if (target.host === 'portail.test' && target.pathname === '/api/3/action/package_search') {
          return jsonResponse({ success: true, result: { count: 1, results: [datasetCkan()] } });
        }
        if (target.host === 'portail.test' && target.pathname === '/api/3/action/datastore_search' && target.searchParams.get('limit') === '1') {
          return jsonResponse({
            success: true,
            result: {
              total: 10,
              fields: [{ id: 'lat' }, { id: 'lon' }],
            },
          });
        }
        if (target.host === 'portail.test' && target.pathname === '/api/3/action/datastore_search_sql') {
          const sql = target.searchParams.get('sql') || '';
          assert.match(sql, /BETWEEN 48\.85 AND 48\.88/);
          assert.match(sql, /BETWEEN 2\.3 AND 2\.36/);
          return jsonResponse({ success: true, result: { records: [{ total: 4 }] } });
        }
        if (target.host === 'osm.test') {
          return jsonResponse({ elements: [{ type: 'count', tags: { total: '0' } }] });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(collecte.couches.cadastre.ok, true);
  assert.deepEqual(collecte.etranger.couchesNonSupportees, []);
  assert.equal(collecte.couches.cadastre.features[0].properties.parcelles, 4);
  const substitution = collecte.etranger.substitutions[0];
  assert.equal(substitution.type, 'officielle');
  assert.match(substitution.source, /Portail ouvert de Testland|Portail officiel/);
  assert.equal(substitution.url, 'https://portail.test/dataset/cadastre-officiel');
  assert.equal(substitution.licence, 'Licence Ouverte 2.0');
  assert.match(substitution.origine, /Jeu de données officiel « Cadastre officiel de Testland » publié par Direction du cadastre/);
  assert.equal(substitution.portee, 'bbox du territoire résolu');
  assert.equal(substitution.objetsLus, 4);
  assert.equal(substitution.methode, 'ckan_datastore_sql');
  assert.equal(collecte.couches.cadastre.meta.source.url, 'https://portail.test/dataset/cadastre-officiel');
  assert.equal(collecte.etranger.sourcesOfficielles.resultats.cadastre.trouve, true);
  assert.equal(collecte.etranger.sourcesOfficielles.resultats.cadastre.licence, 'Licence Ouverte 2.0');
});

test('repli OSM clairement signalé comme mesure non officielle quand aucune source officielle ne compte', async () => {
  resetSourcesMondeCaches();
  const collecte = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'Testland', paysCode: 'ZZ', region: 'Capitale', fournisseur: 'nominatim', label: 'Capitale, Testland' },
    bbox: BBOX,
    recipe: { couches: ['dvf'], primitives: ['maille'], wfs: [], zones: [] },
    options: {
      clock: offlineClock,
      decouverteOfficielle: true,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url) => {
        const target = new URL(url);
        if (target.host === 'query.wikidata.org') return failResponse(503);
        if (target.host === 'data.europa.eu') return jsonResponse({ result: { results: [] } });
        if (target.host === 'osm.test') {
          return jsonResponse({ elements: [{ type: 'count', tags: { total: '12' } }] });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.deepEqual(collecte.etranger.couchesNonSupportees, []);
  const substitution = collecte.etranger.substitutions[0];
  assert.equal(substitution.type, 'osm');
  assert.equal(substitution.objetsLus, 12);
  assert.match(substitution.source, /OpenStreetMap/);
  assert.match(collecte.couches.dvf.meta.note, /Mesure OpenStreetMap réelle, pas un acte officiel/);
  assert.match(collecte.couches.dvf.meta.note, /ni un acte de vente ni un prix/);
});

test('bbox élargie au territoire résolu : lève le blocage, sinon blocage chiffré conservé', async () => {
  resetSourcesMondeCaches();
  const origine = { ...CENTRE, pays: 'Testland', paysCode: 'ZZ', region: 'Région Test', fournisseur: 'nominatim', label: 'Région Test, Testland' };
  const bbox = await bboxTerritoireResolu(origine, BBOX, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      assert.equal(target.host, 'nominatim.openstreetmap.org');
      return jsonResponse([{
        display_name: 'Région Test, Testland',
        type: 'administrative',
        boundingbox: ['48.7', '49.0', '2.1', '2.5'],
      }]);
    },
  });
  assert.equal(bbox.ok, true);
  assert.deepEqual(bbox.bbox, [2.1, 48.7, 2.5, 49]);
  assert.match(bbox.source, /Nominatim/);

  resetSourcesMondeCaches();
  let appelsOverpass = 0;
  const elargi = await collecterDonneesMonde({
    origine,
    bbox: BBOX,
    recipe: SIMULATION_TYPES.contraintes_patrimoine,
    type: 'contraintes_patrimoine',
    options: {
      clock: offlineClock,
      decouverteOfficielle: false,
      elargirBbox: true,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        const target = new URL(url);
        if (target.host === 'nominatim.openstreetmap.org') {
          return jsonResponse([{
            display_name: 'Région Test, Testland',
            type: 'administrative',
            boundingbox: ['48.7', '49.0', '2.1', '2.5'],
          }]);
        }
        if (target.host === 'osm.test') {
          const query = decodeURIComponent(String(init.body || ''));
          appelsOverpass += 1;
          if (query.includes('48.7')) {
            return jsonResponse({ elements: [{ type: 'count', tags: { total: '77' } }] });
          }
          return jsonResponse({ elements: [{ type: 'count', tags: { total: '0' } }] });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.ok(appelsOverpass >= 2);
  assert.deepEqual(elargi.etranger.couchesNonSupportees, []);
  assert.equal(elargi.couches.cadastre.ok, true);
  assert.equal(elargi.couches.cadastre.features[0].properties.parcelles, 77);
  const substitution = elargi.etranger.substitutions[0];
  assert.equal(substitution.type, 'osm');
  assert.match(substitution.portee, /bbox élargie au territoire résolu/);
  assert.match(substitution.portee, /0\.4° × 0\.3°/);
  assert.match(elargi.couches.cadastre.meta.note, /pas un acte officiel/);

  resetSourcesMondeCaches();
  const bloque = await collecterDonneesMonde({
    origine,
    bbox: BBOX,
    recipe: SIMULATION_TYPES.contraintes_patrimoine,
    type: 'contraintes_patrimoine',
    options: {
      clock: offlineClock,
      decouverteOfficielle: false,
      elargirBbox: true,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url) => {
        const target = new URL(url);
        if (target.host === 'nominatim.openstreetmap.org') {
          return jsonResponse([{
            display_name: 'Région Test, Testland',
            type: 'administrative',
            boundingbox: ['48.7', '49.0', '2.1', '2.5'],
          }]);
        }
        if (target.host === 'osm.test') return jsonResponse({ elements: [{ type: 'count', tags: { total: '0' } }] });
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(bloque.couches.cadastre.ok, false);
  assert.equal(bloque.couches.cadastre.blocked.objectsRead, 0);
  assert.match(bloque.couches.cadastre.blocked.reason, /0 objet OSM dans la bbox/);
  assert.match(bloque.couches.cadastre.blocked.reason, /bbox élargie/);
});

test('agrégation qualité : substitutions officielles et OSM séparées, sources officielles listées', () => {
  const rapport = agregerRapportQualite([
    {
      id: 'A', type: 't1', scope: 'etranger', pays: 'Testland', statut: 'resultat',
      substitutions: ['cadastre'], substitutionsDetail: [{
        couche: 'cadastre', type: 'officielle', source: 'Portail officiel Testland — Cadastre',
        url: 'https://portail.test/dataset/cadastre', licence: 'Licence Ouverte 2.0',
        origine: 'Jeu officiel', portee: 'bbox du territoire résolu',
      }],
    },
    {
      id: 'B', type: 't2', scope: 'etranger', pays: 'Testland', statut: 'resultat',
      substitutions: ['dvf'], substitutionsDetail: [{
        couche: 'dvf', type: 'osm', source: 'OpenStreetMap / Overpass — parc résidentiel',
        url: 'https://www.openstreetmap.org/', licence: 'ODbL 1.0 (OpenStreetMap)',
        origine: 'mesure OSM', portee: 'bbox élargie',
      }],
    },
  ]);
  assert.equal(rapport.substitutions.cas, 2);
  assert.deepEqual(rapport.substitutions.parCouche, { cadastre: 1, dvf: 1 });
  assert.deepEqual(rapport.substitutions.parOrigine, { officielle: 1, osm: 1 });
  assert.equal(rapport.substitutions.sourcesOfficielles.length, 1);
  assert.equal(rapport.substitutions.sourcesOfficielles[0].source, 'Portail officiel Testland — Cadastre');
  assert.equal(rapport.substitutions.sourcesOfficielles[0].url, 'https://portail.test/dataset/cadastre');
  assert.equal(rapport.substitutions.sourcesOfficielles[0].cas, 1);
  assert.deepEqual(rapport.substitutions.sourcesOfficielles[0].couches, { cadastre: 1 });
});

test('filtre officiel : un jeu hors sujet (bornes de recharge) est rejeté pour DVF', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Testland', paysCode: 'ZZ', region: 'Capitale' },
    bbox: BBOX,
    layers: ['dvf'],
    contexte: { region: 'Capitale', label: 'Capitale, Testland' },
  }, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'query.wikidata.org') return wikidataPortalResponse();
      if (target.host === 'portail.test') {
        return jsonResponse({
          success: true,
          result: {
            count: 1,
            results: [{
              title: 'Public EV Charging Points DLR',
              name: 'public-ev-charging-points-dlr',
              notes: 'Find public electric vehicle charging points located on council property.',
              license_title: 'Creative Commons Attribution 4.0',
              resources: [{ id: 'ev', format: 'CSV', url: 'https://portail.test/ev.csv', datastore_active: true }],
            }],
          },
        });
      }
      if (target.host === 'data.europa.eu') return jsonResponse({ result: { results: [] } });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(res.resultats.dvf, null);
  assert.equal(res.details.dvf.trouve, false);
});

test('chercherSourcesOfficielles : aucune source officielle retournée si hors sujet', async () => {
  resetSourcesMondeCaches();
  const res = await chercherSourcesOfficielles({
    origine: { pays: 'Testland', paysCode: 'ZZ', region: 'Capitale' },
    bbox: BBOX,
    layers: ['permis'],
    contexte: { region: 'Capitale', label: 'Capitale, Testland' },
  }, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'query.wikidata.org') return wikidataPortalResponse();
      if (target.host === 'portail.test') {
        return jsonResponse({ success: true, result: { count: 0, results: [] } });
      }
      if (target.host === 'data.europa.eu') return jsonResponse({ result: { results: [] } });
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.resultats.permis, null);
  assert.equal(res.details.permis.trouve, false);
  assert.ok(res.portails.length >= 1);
});

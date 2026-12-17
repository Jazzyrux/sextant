import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { simulationRoute, SIMULATION_ROUTE } from '../scripts/atlas-simulation.mjs';
import { resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import { territoireScope } from '../src/layers/atlas/caseCatalogue.js';
import {
  SIMULATION_TYPES,
  runSimulationEngine,
} from '../src/layers/atlas/simulationEngine.js';
import { agregerRapportQualite } from '../src/layers/atlas/simulationQualite.js';
import {
  EQUIVALENTS_MONDE,
  SELECTEURS_POI_GENERIQUES,
  collecterDonneesMonde,
  comptesOsmMonde,
  decouvrirCategoriesOsm,
  donneesOsmMonde,
  populationMonde,
  resetSourcesMondeCaches,
} from '../src/layers/atlas/sourcesMonde.js';

const publicDir = new URL('../public/', import.meta.url);
const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const failResponse = (status = 503) => new Response('indisponible', { status });
const offlineClock = () => Date.UTC(2026, 11, 17, 9, 5);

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

function photonFeature({ name, countrycode, osmValue = 'city', lon, lat }) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      name, countrycode, country: name, osm_key: 'place', osm_value: osmValue, type: osmValue,
    },
  };
}

function nominatimCandidate({ name, lat, lon, countryCode = 'de', type = 'state', addresstype = 'state', category = 'boundary' }) {
  return {
    lat: String(lat),
    lon: String(lon),
    display_name: `${name}, pays`,
    name,
    address: { country_code: countryCode },
    category,
    type,
    addresstype,
    extratags: {},
  };
}

const BBOX = [2.3, 48.85, 2.36, 48.88];
const CENTRE = { lat: 48.865, lon: 2.33 };

function osmObjectElements(prefix, count = 8) {
  const elements = [];
  for (let i = 0; i < count; i += 1) {
    const lon = 2.305 + (i % 4) * 0.015;
    const lat = 48.853 + Math.floor(i / 4) * 0.018;
    elements.push({
      type: 'node',
      id: `${prefix}-${i}`,
      lat,
      lon,
      tags: prefix === 'poi'
        ? { name: `Commerce ${i}`, shop: 'bakery' }
        : { 'addr:housenumber': String(i + 1), 'addr:street': 'Rue Test', 'addr:city': 'Paris' },
    });
  }
  return elements;
}

test('découverte de classe OSM : Taginfo, thésaurus sectoriel et repli générique sans table de pays', async () => {
  resetSourcesMondeCaches();
  const taginfo = await decouvrirCategoriesOsm({
    secteur: 'Boulangerie-pâtisserie',
    activite: 'boulangerie-pâtisserie',
  }, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      assert.equal(target.host, 'taginfo.openstreetmap.org');
      assert.equal(target.searchParams.get('query'), 'boulangerie-pâtisserie');
      return jsonResponse({ data: [{ key: 'shop', value: 'bakery' }] });
    },
  });
  assert.equal(taginfo.ok, true);
  assert.equal(taginfo.source, 'taginfo');
  assert.deepEqual(taginfo.selecteurs, ['nwr["shop"="bakery"]']);
  assert.deepEqual(taginfo.categories, [{ key: 'shop', value: 'bakery', values: ['bakery'] }]);

  resetSourcesMondeCaches();
  const inconnu = await decouvrirCategoriesOsm({ secteur: 'Zorglub intersidéral', activite: 'zorglub' }, {
    fetchImpl: async (url) => {
      const target = new URL(url);
      assert.equal(target.host, 'taginfo.openstreetmap.org');
      return jsonResponse({ data: [{ key: 'shop', value: 'books' }] });
    },
  });
  assert.equal(inconnu.source, 'taginfo');
  assert.deepEqual(inconnu.selecteurs, ['nwr["shop"="books"]']);

  resetSourcesMondeCaches();
  const logistique = await decouvrirCategoriesOsm({
    secteur: 'Entrepôt et plateforme logistique',
    activite: 'logistique et entreposage',
  }, {
    fetchImpl: async () => jsonResponse({ data: [{ key: 'amenity', value: 'mortuary' }] }),
  });
  assert.equal(logistique.source, 'lexique');
  assert.ok(logistique.selecteurs.some((selecteur) => selecteur.includes('office') && selecteur.includes('logistics')));
  assert.ok(!logistique.selecteurs.some((selecteur) => selecteur.includes('mortuary')));

  resetSourcesMondeCaches();
  const repli = await decouvrirCategoriesOsm({ secteur: 'Zorglub intersidéral', activite: 'zorglub' }, {
    fetchImpl: async () => failResponse(503),
  });
  assert.equal(repli.ok, false);
  assert.equal(repli.source, 'repli');
  assert.deepEqual(repli.selecteurs, SELECTEURS_POI_GENERIQUES.slice());
  assert.match(repli.raison, /Taginfo|Aucun tag/);
});

test('objets OSM géolocalisés : comptages + points réels, catégorie et repli POI génériques', async () => {
  resetSourcesMondeCaches();
  const queries = [];
  const donnees = await donneesOsmMonde({
    bbox: BBOX,
    besoinComptes: true,
    besoinObjetsEntreprises: true,
    besoinObjetsBan: true,
    selecteurs: ['nwr["shop"="bakery"]'],
    categories: [{ key: 'shop', value: 'bakery', values: ['bakery'] }],
    options: {
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        queries.push(decodeURIComponent(String(init.body || '')));
        return jsonResponse({
          osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
          elements: [
            { type: 'count', tags: { total: '42' } },
            { type: 'count', tags: { total: '99' } },
            { type: 'count', tags: { total: '17' } },
            ...osmObjectElements('poi', 6),
            ...osmObjectElements('adr', 6),
          ],
        });
      },
    },
  });
  assert.equal(donnees.ok, true);
  assert.deepEqual(donnees.counts, { affaires: 42, adresses: 99, routes: 17 });
  assert.equal(donnees.features.entreprises.length, 6);
  assert.equal(donnees.features.ban.length, 6);
  assert.equal(donnees.repliGenerique, false);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /out count/);
  assert.match(queries[0], /out center 300/);
  assert.ok(queries[0].includes('nwr["addr:housenumber"]'));
  assert.equal(donnees.features.entreprises[0].properties.etablissements, 1);
  assert.equal(donnees.features.entreprises[0].properties.categorie_osm, 'shop=bakery');
  assert.equal(donnees.features.ban[0].properties.adresses, 1);

  // Catégorie trop rare (une seule maille) : repli sur les POI génériques réels.
  resetSourcesMondeCaches();
  const requetes = [];
  const repli = await donneesOsmMonde({
    bbox: BBOX,
    besoinComptes: true,
    besoinObjetsEntreprises: true,
    besoinObjetsBan: false,
    selecteurs: ['nwr["shop"="bakery"]'],
    categories: [{ key: 'shop', value: 'bakery', values: ['bakery'] }],
    options: {
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        const query = decodeURIComponent(String(init.body || ''));
        requetes.push(query);
        if (query.includes('out center 200')) {
          return jsonResponse({
            osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
            elements: osmObjectElements('generic', 6).map((element) => ({
              ...element,
              tags: { name: element.tags.name, amenity: 'cafe' },
            })),
          });
        }
        return jsonResponse({
          osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
          elements: [
            { type: 'count', tags: { total: '1' } },
            { type: 'count', tags: { total: '0' } },
            { type: 'count', tags: { total: '0' } },
            { type: 'node', id: 'seul', lat: BBOX[1] + 0.001, lon: BBOX[0] + 0.001, tags: { shop: 'bakery' } },
          ],
        });
      },
    },
  });
  assert.equal(repli.ok, true);
  assert.equal(repli.repliGenerique, true);
  assert.equal(requetes.length, 2);
  assert.ok(repli.features.entreprises.length >= 2);
});

test('tournée étrangère : objets OSM réels multi-mailles, aucun points_insuffisants', async () => {
  resetSourcesMondeCaches();
  const collecte = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'France', paysCode: 'FR', iso3: 'FRA', region: 'Paris', fournisseur: 'nominatim' },
    bbox: BBOX,
    recipe: SIMULATION_TYPES.tournee_terrain,
    type: 'tournee_terrain',
    secteur: 'Boulangerie-pâtisserie',
    activite: 'boulangerie-pâtisserie',
    options: {
      clock: offlineClock,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        const target = new URL(url);
        if (target.host === 'taginfo.openstreetmap.org') {
          return jsonResponse({ data: [{ key: 'shop', value: 'bakery' }] });
        }
        if (target.host === 'osm.test') {
          assert.match(decodeURIComponent(String(init.body || '')), /out center 300/);
          return jsonResponse({
            osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
            elements: [
              { type: 'count', tags: { total: '8' } },
              { type: 'count', tags: { total: '8' } },
              { type: 'count', tags: { total: '12' } },
              ...osmObjectElements('poi', 8),
              ...osmObjectElements('adr', 8),
            ],
          });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(collecte.couches.entreprises.ok, true);
  assert.equal(collecte.couches.entreprises.features.length, 8);
  assert.equal(collecte.couches.ban.ok, true);
  assert.equal(collecte.couches.ban.features.length, 8);
  assert.equal(collecte.etranger.categorieOsm.source, 'taginfo');
  assert.ok(collecte.etranger.categorieOsm.selecteurs.includes('nwr["shop"="bakery"]'));

  const result = await runSimulationEngine({
    type: 'tournee_terrain',
    bbox: BBOX,
    couches: collecte.couches,
    wfs: collecte.wfs,
    zones: collecte.zones,
    seuils: {},
    filtres: {},
    chargerVoyage: async (points) => ({
      ok: true,
      source: { name: 'OSRM test', endpoint: 'https://osrm.test', license: 'ODbL' },
      matrix: {
        durations: points.map(() => points.map(() => 120)),
        distances: points.map(() => points.map(() => 1000)),
      },
      pairs: points.length * (points.length - 1),
      bytes: 0,
      latencyMs: 0,
    }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.statut, 'resultat');
  assert.ok(result.totaux.maillesOccupees >= 2);
  assert.ok(result.rendu.tournee.arrets.length >= 2);
  assert.ok(!(result.blocages || []).some((entry) => entry.code === 'points_insuffisants'));
});

test('équivalents ouverts DVF, cadastre et permis : source, origine, comptage réel ou blocage chiffré', async () => {
  resetSourcesMondeCaches();
  const requete = [];
  const collecte = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'Irlande', paysCode: 'IE', region: 'Dublin', fournisseur: 'nominatim' },
    bbox: BBOX,
    recipe: { couches: ['dvf', 'cadastre', 'permis'], primitives: ['maille'], wfs: [], zones: [] },
    options: {
      clock: offlineClock,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        requete.push(decodeURIComponent(String(init.body || '')));
        return jsonResponse({
          osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
          elements: [
            { type: 'count', tags: { total: '4046' } },
            { type: 'count', tags: { total: '44597' } },
            { type: 'count', tags: { total: '124' } },
          ],
        });
      },
    },
  });
  assert.equal(requete.length, 1);
  assert.match(requete[0], /building.*residential/);
  assert.match(requete[0], /way\["building"\]/);
  assert.match(requete[0], /construction/);
  assert.deepEqual(collecte.etranger.couchesNonSupportees, []);
  assert.deepEqual(collecte.etranger.substitutions.map((entry) => entry.couche), ['dvf', 'cadastre', 'permis']);
  for (const layer of ['dvf', 'cadastre', 'permis']) {
    const entree = collecte.couches[layer];
    assert.equal(entree.ok, true);
    assert.match(entree.meta.source.name, /OpenStreetMap/);
    assert.equal(entree.meta.source.license, EQUIVALENTS_MONDE[layer].licence);
    assert.match(entree.meta.note, /substitut ouvert mondial/);
    assert.equal(entree.meta.substitution.couche, layer);
    assert.equal(entree.meta.substitution.pays, 'Irlande');
    assert.equal(entree.meta.substitution.portee, 'bbox du territoire résolu (source ouverte mondiale, aucune table par pays)');
  }
  assert.equal(collecte.couches.dvf.features[0].properties.ventes, 4046);
  assert.equal(collecte.couches.cadastre.features[0].properties.parcelles, 44597);
  assert.equal(collecte.couches.permis.features[0].properties.permis, 124);

  resetSourcesMondeCaches();
  const vide = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'Irlande', paysCode: 'IE', region: 'Dublin', fournisseur: 'nominatim' },
    bbox: BBOX,
    recipe: { couches: ['dvf', 'cadastre', 'permis'], primitives: ['maille'], wfs: [], zones: [] },
    options: {
      clock: offlineClock,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async () => jsonResponse({
        elements: [
          { type: 'count', tags: { total: '0' } },
          { type: 'count', tags: { total: '0' } },
          { type: 'count', tags: { total: '0' } },
        ],
      }),
    },
  });
  assert.deepEqual(vide.etranger.couchesNonSupportees, ['dvf', 'cadastre', 'permis']);
  assert.deepEqual(vide.etranger.substitutions, []);
  for (const layer of ['dvf', 'cadastre', 'permis']) {
    assert.equal(vide.couches[layer].ok, false);
    assert.match(vide.couches[layer].blocked.reason, /Aucune source mondiale ouverte/);
    assert.match(vide.couches[layer].blocked.reason, /0 objet OSM dans la bbox/);
    assert.equal(vide.couches[layer].blocked.objectsRead, 0);
  }

  const result = await runSimulationEngine({
    type: 'controle_urbanisme',
    bbox: BBOX,
    couches: collecte.couches,
    wfs: {},
    zones: {},
    seuils: {},
    filtres: {},
  });
  assert.equal(result.ok, true);
  assert.equal(result.totaux.metriques.permis.total, 124);
  assert.equal(result.totaux.metriques.parcelles.total, 44597);
});

test('points linéaires OSM réels : dernier repli tournée quand la maille ne contient ni commerce ni adresse', async () => {
  resetSourcesMondeCaches();
  const collecte = await collecterDonneesMonde({
    origine: { ...CENTRE, pays: 'Canada', paysCode: 'CA', region: 'Colombie-Britannique', fournisseur: 'nominatim' },
    bbox: BBOX,
    recipe: SIMULATION_TYPES.tournee_terrain,
    type: 'tournee_terrain',
    secteur: 'Réseaux et infrastructures',
    activite: 'réseaux et infrastructures',
    options: {
      clock: offlineClock,
      overpassEndpoints: ['https://osm.test/api/interpreter'],
      fetchImpl: async (url, init) => {
        const target = new URL(url);
        if (target.host === 'taginfo.openstreetmap.org') return failResponse(503);
        if (target.host === 'osm.test') {
          const query = decodeURIComponent(String(init.body || ''));
          if (query.includes('out geom')) {
            return jsonResponse({
              elements: [{
                type: 'way',
                id: 486861514,
                tags: { highway: 'tertiary', name: 'Route forestière réelle' },
                geometry: [
                  { lat: BBOX[1] + 0.002, lon: BBOX[0] + 0.002 },
                  { lat: BBOX[1] + 0.01, lon: BBOX[0] + 0.02 },
                  { lat: BBOX[1] + 0.02, lon: BBOX[0] + 0.04 },
                  { lat: BBOX[3] - 0.002, lon: BBOX[2] - 0.002 },
                ],
              }],
            });
          }
          return jsonResponse({
            elements: [
              { type: 'count', tags: { total: '0' } },
              { type: 'count', tags: { total: '0' } },
              { type: 'count', tags: { total: '1' } },
            ],
          });
        }
        throw new Error(`source inattendue : ${url}`);
      },
    },
  });
  assert.equal(collecte.etranger.pointsReelsGeolocalises, 4);
  assert.equal(collecte.pointsReels.length, 4);
  assert.ok(collecte.pointsReels.every((point) => point.properties.points_osm === 1));
  const result = await runSimulationEngine({
    type: 'tournee_terrain',
    bbox: BBOX,
    couches: collecte.couches,
    wfs: collecte.wfs,
    zones: collecte.zones,
    pointsReels: collecte.pointsReels,
    seuils: {},
    filtres: {},
    chargerVoyage: async (points) => ({
      ok: true,
      source: { name: 'OSRM test', endpoint: 'https://osrm.test', license: 'ODbL' },
      matrix: {
        durations: points.map(() => points.map(() => 180)),
        distances: points.map(() => points.map(() => 1500)),
      },
      pairs: points.length * (points.length - 1),
      bytes: 0,
      latencyMs: 0,
    }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.statut, 'resultat');
  assert.ok(result.rendu.tournee.arrets.length >= 2);
  assert.ok(!(result.blocages || []).some((entry) => entry.code === 'points_insuffisants'));
});

test('résilience Overpass : retry par serveur, repli multi-endpoints et cache', async () => {
  resetSourcesMondeCaches();
  let appelsPremier = 0;
  let appelsSecond = 0;
  const overpass = await comptesOsmMonde([8.9, 48.4, 9.1, 48.6], {
    overpassEndpoints: ['https://premier.test/api/interpreter', 'https://second.test/api/interpreter'],
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'premier.test') { appelsPremier += 1; return failResponse(504); }
      if (target.host === 'second.test') {
        appelsSecond += 1;
        return jsonResponse({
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
  assert.equal(appelsPremier, 2);
  assert.equal(appelsSecond, 1);
  assert.equal(overpass.attempts.length, 2);
  assert.equal(overpass.attempts[0].ok, false);
  assert.equal(overpass.attempts[0].tentatives, 2);
  assert.equal(overpass.attempts[1].ok, true);
  assert.equal(overpass.attempts[1].tentatives, 1);

  resetSourcesMondeCaches();
  let appelsCache = 0;
  const optionsCache = {
    cacheActif: true,
    overpassEndpoints: ['https://cache.test/api/interpreter'],
    fetchImpl: async () => {
      appelsCache += 1;
      return jsonResponse({
        elements: [
          { type: 'count', tags: { total: '1' } },
          { type: 'count', tags: { total: '2' } },
          { type: 'count', tags: { total: '3' } },
        ],
      });
    },
  };
  const premier = await comptesOsmMonde([8.9, 48.4, 9.1, 48.6], optionsCache);
  const second = await comptesOsmMonde([8.9, 48.4, 9.1, 48.6], optionsCache);
  assert.equal(premier.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(appelsCache, 1);
});

test('résilience Banque mondiale : retry puis repli REST Countries et cache', async () => {
  resetSourcesMondeCaches();
  let appelsIndicateur = 0;
  const origine = {
    lat: 45.5, lon: 9.5, pays: 'Italie', paysCode: 'IT', iso3: 'ITA',
    region: 'Lombardie', population: null, nuts: null, fournisseur: 'nominatim',
  };
  const retry = await populationMonde(origine, {
    clock: offlineClock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/IT') {
        return jsonResponse([{ page: 1 }, [{
          id: 'ITA', iso2Code: 'IT', name: 'Italy', capitalCity: 'Rome',
          latitude: '41.9', longitude: '12.5', region: { value: 'Europe' }, incomeLevel: { value: 'High income' },
        }]]);
      }
      if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/ITA/indicator/SP.POP.TOTL') {
        appelsIndicateur += 1;
        if (appelsIndicateur < 3) return failResponse(503);
        return jsonResponse([{ page: 1 }, [{ date: '2024', value: 58989749 }]]);
      }
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.feature.properties.population, 58989749);
  assert.match(retry.meta.source.name, /Banque mondiale/);
  assert.equal(appelsIndicateur, 3);

  resetSourcesMondeCaches();
  let appelsRest = 0;
  const repli = await populationMonde(origine, {
    clock: offlineClock,
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/IT') {
        return jsonResponse([{ page: 1 }, [{ id: 'ITA', iso2Code: 'IT', name: 'Italy' }]]);
      }
      if (target.host === 'api.worldbank.org' && target.pathname === '/v2/country/ITA/indicator/SP.POP.TOTL') {
        return failResponse(503);
      }
      if (target.host === 'restcountries.com') {
        appelsRest += 1;
        return jsonResponse([{ name: { common: 'Italy' }, cca3: 'ITA', population: 58989749 }]);
      }
      throw new Error(`source inattendue : ${url}`);
    },
  });
  assert.equal(repli.ok, true);
  assert.equal(repli.feature.properties.population, 58989749);
  assert.match(repli.meta.source.name, /REST Countries/);
  assert.equal(repli.feature.properties.portee, 'pays (REST Countries)');
  assert.equal(appelsRest, 1);
  assert.ok(repli.tentatives.some((entry) => entry.fournisseur === 'restcountries' && entry.ok));
});

test('qualité : comptage des substitutions par couche et non-régression France', () => {
  const rapport = agregerRapportQualite([
    { id: 'A', type: 't1', scope: 'etranger', pays: 'Irlande', statut: 'resultat', substitutions: ['dvf', 'cadastre'] },
    { id: 'B', type: 't2', scope: 'etranger', pays: 'Irlande', statut: 'resultat', substitutions: ['cadastre'] },
    { id: 'C', type: 't3', scope: 'etranger', pays: 'Italie', statut: 'bloque', blocages: [{ code: 'source_bloquee', source: 'zone-flux:dvf' }] },
    { id: 'D', type: 't4', scope: 'metropole', statut: 'resultat' },
  ]);
  assert.equal(rapport.substitutions.cas, 2);
  assert.deepEqual(rapport.substitutions.parCouche, { cadastre: 2, dvf: 1 });

  const fr = territoireScope({
    territoire: 'Commune de Paris (75056)',
    territoire_code: 'FR-COM-75056',
    simulation: { parametres: { niveau: 'commune' } },
  });
  assert.equal(fr.scope, 'metropole');
  assert.equal(fr.pays, null);
});

test('route HTTP étrangère : DVF substitué par source ouverte, origine et export texte', async () => {
  resetCaseCatalogueCache();
  resetSourcesMondeCaches();
  const env = assetsEnv();
  const options = {
    clock: offlineClock,
    fetchImpl: async (url) => {
      const target = new URL(url);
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
          return jsonResponse([nominatimCandidate({ name: 'Bade-Wurtemberg', lat: 48.53775, lon: 9.041169 })]);
        }
        return jsonResponse([]);
      }
      if (target.host === 'ovp.dresel.systems' || target.host === 'maps.vk.com') {
        return jsonResponse({
          osm3s: { timestamp_osm_base: '2026-12-17T08:00:00Z' },
          elements: [{ type: 'count', tags: { total: '4046' } }],
        });
      }
      throw new Error(`source inattendue : ${url}`);
    },
  };
  const response = await simulationRoute(new Request(`https://sextant.test${SIMULATION_ROUTE}?cas=ATL-00051`), env, options);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.etranger.couchesNonSupportees.length, 0);
  assert.deepEqual(body.etranger.substitutions.map((entry) => entry.couche), ['dvf']);
  assert.match(body.sources[0].source, /parc résidentiel/);
  assert.match(body.sources[0].note, /ni un acte de vente ni un prix/);
  assert.equal(body.sources[0].substitution.couche, 'dvf');
  assert.equal(body.tableau.lignes[0].metriques.ventes, 4046);

  const texte = await simulationRoute(new Request(`https://sextant.test${SIMULATION_ROUTE}?cas=ATL-00051&format=texte`), env, options);
  assert.equal(texte.status, 200);
  const texteBody = await texte.text();
  assert.match(texteBody, /parc résidentiel/);
  assert.match(texteBody, /substitut ouvert mondial/);
});

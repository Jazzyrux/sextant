import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

import {
  FLUX_CACHE_TTL_MS,
  WfsFluxError,
  parseCapabilities,
  queryZone,
  resetWfsFluxCaches,
} from '../src/layers/franceIgn/wfsFlux.js';
import { wfsZoneRoute } from '../scripts/atlas-wfs-zone.mjs';

const TYPE_NAME = 'PAYS_TEST:routes_du_sud';

function capabilitiesXml({ typeName = TYPE_NAME, countDefault = 7 } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues>
        <ows:Value>application/gml+xml; version=3.2</ows:Value>
        <ows:Value>application/json</ows:Value>
      </ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:NoValues/><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  <FeatureType>
    <Name>${typeName}</Name>
    <Title>BD TOPO® : Tronçons de route</Title>
    <Abstract>Tronçons de route − BD TOPO® V3 ; édition 2026-12-16</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>
  </FeatureType>
</wfs:WFS_Capabilities>`;
}

const SCHEMA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2">
  <xsd:complexType name="routesType">
    <xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
      <xsd:element maxOccurs="1" minOccurs="0" name="cleabs" nillable="true" type="xsd:string"/>
      <xsd:element maxOccurs="1" minOccurs="0" name="nature" nillable="true" type="xsd:string"/>
      <xsd:element maxOccurs="1" minOccurs="0" name="geometrie" nillable="true" type="gml:CurvePropertyType"/>
    </xsd:sequence></xsd:extension></xsd:complexContent>
  </xsd:complexType>
  <xsd:element name="troncon_de_route" substitutionGroup="gml:AbstractFeature" type="x:routesType"/>
</xsd:schema>`;

function feature(id, lon = 2.31, lat = 48.85) {
  return {
    type: 'Feature',
    id,
    geometry: {
      type: 'LineString',
      coordinates: [[lon, lat], [lon + 0.01, lat + 0.005], [lon + 0.02, lat]],
    },
    properties: { cleabs: id, nature: 'Route à 1 chaussée' },
  };
}

function fakeWfs({
  typeName = TYPE_NAME,
  totalHits = 20_000_000,
  matched = 3,
  pages = new Map([[0, [feature('a'), feature('b')]], [2, [feature('c')]]]),
  failGetFeature = false,
  pageStatus = 200,
  emptySecondPage = false,
} = {}) {
  const requests = [];
  const fetchImpl = async (url) => {
    const textUrl = String(url);
    requests.push(textUrl);
    const parsed = new URL(textUrl);
    const request = parsed.searchParams.get('request');
    if (request === 'GetCapabilities') return new Response(capabilitiesXml({ typeName }), { status: 200 });
    if (request === 'DescribeFeatureType') return new Response(SCHEMA_XML, { status: 200 });
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return new Response(`<wfs:FeatureCollection numberMatched="${totalHits}" numberReturned="0"/>`, { status: 200 });
    }
    if (request === 'GetFeature') {
      if (failGetFeature) return new Response('panne simulee', { status: 500 });
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      let rows = pages.get(start) || [];
      if (emptySecondPage && start > 0) rows = [];
      const body = {
        type: 'FeatureCollection',
        numberMatched: matched,
        numberReturned: rows.length,
        features: rows,
      };
      return new Response(JSON.stringify(body), {
        status: pageStatus,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('introuvable', { status: 404 });
  };
  return { fetchImpl, requests };
}

test('étape 9 — découverte dynamique : typeName, CRS et pagination lus dans GetCapabilities', async () => {
  resetWfsFluxCaches();
  const source = readFileSync('src/layers/franceIgn/wfsFlux.js', 'utf8');
  for (const forbidden of [
    'BDTOPO_V3:',
    'LIMITES_ADMINISTRATIVES_EXPRESS',
    'troncon_de_route',
    'cours_d_eau',
    'surface_hydrographique',
  ]) {
    assert.ok(!source.includes(forbidden), `aucun typeName en dur dans le module (${forbidden})`);
  }
  const server = fakeWfs({ typeName: 'SERVICE_INCONNU:couche_choisie', matched: 2, pages: new Map([[0, [feature('a'), feature('b')]]]) });
  const result = await queryZone({
    layerId: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    zoom: 500,
    fetchImpl: server.fetchImpl,
    cache: new Map(),
  });
  assert.equal(result.typeName, 'SERVICE_INCONNU:couche_choisie', 'typeName vient de GetCapabilities');
  assert.equal(result.crs, 'urn:ogc:def:crs:EPSG::4326', 'CRS vient de GetCapabilities');
  assert.equal(result.countDefault, 7, 'pagination vient de CountDefault');
  assert.equal(result.totalCount, 20_000_000, 'nombre total vient de resultType=hits');
  assert.equal(result.objects, 2);
  assert.equal(result.matched, 2);
  assert.equal(result.pages, 1);
  assert.equal(result.complete, true);

  const pageRequests = server.requests
    .map((url) => new URL(url))
    .filter((url) => url.searchParams.get('request') === 'GetFeature' && url.searchParams.get('resultType') !== 'hits');
  assert.equal(pageRequests.length, 1, 'une zone tient sur une seule page utile');
  const page = pageRequests[0];
  assert.equal(page.searchParams.get('typeNames'), 'SERVICE_INCONNU:couche_choisie');
  assert.equal(page.searchParams.get('count'), '7');
  assert.equal(page.searchParams.get('startIndex'), '0');
  assert.equal(page.searchParams.get('bbox'), '2.3,48.85,2.4,48.89,EPSG:4326');
  assert.equal(page.searchParams.get('srsName'), 'urn:ogc:def:crs:EPSG::4326');
  assert.match(page.searchParams.get('propertyName') || '', /geometrie/);
  assert.ok(result.bytes > 0 && result.latencyMs >= 0);
  assert.ok(result.bytes < 20_000_000, "ne télécharge pas le jeu entier");
  assert.equal(result.features[0].parts.length, 1);
  assert.equal(result.features[0].vertices, 3);
});

test('étape 9 — pagination complète : toutes les pages de la zone, sans troncature', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 3 });
  const result = await queryZone({
    layerId: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    zoom: 500,
    fetchImpl: server.fetchImpl,
    cache: new Map(),
  });
  assert.equal(result.objects, 3, 'les 3 objets annoncés sont lus');
  assert.equal(result.matched, 3);
  assert.equal(result.pages, 2);
  assert.equal(result.complete, true);
  const pageRequests = server.requests
    .map((url) => new URL(url))
    .filter((url) => url.searchParams.get('request') === 'GetFeature' && url.searchParams.get('resultType') !== 'hits');
  assert.deepEqual(pageRequests.map((url) => url.searchParams.get('startIndex')), ['0', '2']);
  assert.ok(pageRequests.every((url) => url.searchParams.get('bbox') === '2.3,48.85,2.4,48.89,EPSG:4326'));

  resetWfsFluxCaches();
  const incomplete = fakeWfs({ matched: 3, emptySecondPage: true });
  await assert.rejects(
    () => queryZone({
      layerId: 'roads',
      bbox: [2.3, 48.85, 2.4, 48.89],
      zoom: 500,
      fetchImpl: incomplete.fetchImpl,
      cache: new Map(),
    }),
    (error) => {
      assert.ok(error instanceof WfsFluxError);
      const d = error.details;
      assert.equal(d.objectsRead, 2, 'objets lus');
      assert.equal(d.matched, 3, 'objets annoncés');
      assert.equal(d.pages, 2);
      assert.ok(typeof d.request === 'string' && d.request.includes('startIndex=2'), 'demande nommée');
      assert.equal(d.responseStatus, 200, 'réponse nommée');
      assert.ok(typeof d.response === 'string' && d.response.length > 0);
      assert.ok(d.bytes > 0, 'taille chiffrée');
      assert.ok(d.latencyMs >= 0, 'latence chiffrée');
      return true;
    },
  );
});

test('étape 9 — un plafond technique est un blocage chiffré, jamais une coupe silencieuse', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({
    matched: 1000,
    pages: new Map([[0, [feature('a'), feature('b')]]]),
  });
  await assert.rejects(
    () => queryZone({
      layerId: 'roads',
      bbox: [2.3, 48.85, 2.4, 48.89],
      zoom: 500,
      fetchImpl: server.fetchImpl,
      cache: new Map(),
      maxObjects: 10,
    }),
    (error) => {
      assert.ok(error instanceof WfsFluxError);
      assert.match(error.message, /plafond/i);
      const d = error.details;
      assert.equal(d.objectsRead, 2);
      assert.equal(d.matched, 1000);
      assert.equal(d.pages, 1);
      assert.deepEqual(d.limit, { maxObjects: 10 });
      assert.ok(typeof d.request === 'string' && d.request.includes('bbox='));
      assert.equal(d.responseStatus, 200);
      assert.ok(typeof d.response === 'string' && d.response.includes('numberMatched'));
      assert.ok(d.bytes > 0 && d.latencyMs >= 0);
      return true;
    },
  );

  resetWfsFluxCaches();
  const failing = fakeWfs({ failGetFeature: true });
  await assert.rejects(
    () => queryZone({
      layerId: 'roads',
      bbox: [2.3, 48.85, 2.4, 48.89],
      zoom: 500,
      fetchImpl: failing.fetchImpl,
      cache: new Map(),
    }),
    (error) => {
      assert.ok(error instanceof WfsFluxError);
      assert.equal(error.details.responseStatus, 500);
      assert.equal(error.details.objectsRead, 0);
      assert.ok(error.details.request.includes('request=GetFeature'));
      assert.ok(error.details.response.includes('panne simulee'));
      assert.ok(error.details.bytes > 0 && error.details.latencyMs >= 0);
      return true;
    },
  );
});

test('étape 9 — cache court par zone : une deuxième demande ne rappelle pas le WFS, puis expire', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 2, pages: new Map([[0, [feature('a'), feature('b')]]]) });
  const cache = new Map();
  let now = 1_000_000;
  const clock = () => now;
  const base = {
    layerId: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    zoom: 500,
    fetchImpl: server.fetchImpl,
    clock,
    cache,
    cacheTtlMs: FLUX_CACHE_TTL_MS,
  };
  const first = await queryZone(base);
  assert.equal(first.cached, false);
  const pageRequests = () => server.requests.filter((url) => url.includes('request=GetFeature') && !url.includes('resultType=hits')).length;
  assert.equal(pageRequests(), 1);
  const second = await queryZone(base);
  assert.equal(second.cached, true);
  assert.equal(second.objects, first.objects);
  assert.equal(pageRequests(), 1, 'aucun nouvel appel GetFeature pour la même zone');
  now += FLUX_CACHE_TTL_MS + 1;
  const third = await queryZone(base);
  assert.equal(third.cached, false);
  assert.equal(pageRequests(), 2, 'le cache court expire et la source est relue');
});

test('étape 9 — route /api/atlas/wfs-zone et repli sur la couche locale existante', async () => {
  resetWfsFluxCaches();
  const localRivers = {
    features: [
      {
        id: 'r1',
        title: 'Rivière locale',
        geometry: 'line',
        parts: [[[2.3, 48.85], [2.31, 48.86]]],
        vertices: 2,
        bounds: [2.3, 48.85, 2.31, 48.86],
        lengthKm: 1.5,
      },
      {
        id: 'r2',
        title: 'Rivière hors zone',
        geometry: 'line',
        parts: [[[-10, -10], [-9.9, -9.9]]],
        vertices: 2,
        bounds: [-10, -10, -9.9, -9.9],
        lengthKm: 1.5,
      },
    ],
  };
  const assetFetch = async (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/data/layers/rivers.json') return new Response(JSON.stringify(localRivers), { status: 200 });
    return new Response('', { status: 404 });
  };
  const failingFetch = async () => {
    throw new Error('WFS coupé');
  };
  const request = new Request('https://atlas.local/api/atlas/wfs-zone?layer=waterways&bbox=2.3,48.85,2.4,48.89&zoom=500');
  const response = await wfsZoneRoute(request, { ASSETS: { fetch: assetFetch } }, { fetchImpl: failingFetch, clock: () => 1234 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.fallback, true);
  assert.equal(body.fallbackLayer, 'rivers');
  assert.equal(body.features.length, 1, 'seule la rivière locale de la zone est reprise');
  assert.equal(body.features[0].id, 'r1');
  assert.ok(body.blocked, 'le blocage WFS reste chiffré dans la réponse de repli');
  for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
    assert.ok(field in body.blocked, `blocage.${field}`);
  }
  assert.match(body.blocked.response, /WFS coupé/);

  const roadsRequest = new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500');
  const roads = await wfsZoneRoute(roadsRequest, { ASSETS: { fetch: assetFetch } }, { fetchImpl: failingFetch, clock: () => 1234 });
  assert.equal(roads.status, 503);
  const roadsBody = await roads.json();
  assert.equal(roadsBody.ok, false);
  assert.equal(roadsBody.fallbackLayer, null);
  assert.ok(roadsBody.blocked.bytes >= 0 && roadsBody.blocked.latencyMs >= 0);
  assert.match(roadsBody.error, /objets lus/);

  const invalid = await wfsZoneRoute(new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=ouest&zoom=500'));
  assert.equal(invalid.status, 400);
});

test('étape 9 — front : le module de flux expose les 7 couches et demande la bbox visible', () => {
  const code = readFileSync('public/atlas/wfs-flux.js', 'utf8');
  const sandbox = {
    window: {},
    URLSearchParams,
    fetch: async () => new Response('{}', { status: 500 }),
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
  new Script(code).runInNewContext(sandbox);
  const flux = sandbox.window.ATLAS_WFS_FLUX;
  assert.ok(flux);
  const catalog = flux.catalog();
  assert.equal(catalog.length, 7);
  assert.deepEqual(catalog.map((entry) => entry.id), [
    'lignes-france-waterways',
    'lignes-france-lakes',
    'lignes-france-roads',
    'lignes-france-limites',
    'lignes-france-limites-regions',
    'lignes-france-limites-epci',
    'lignes-france-limites-communes',
  ]);
  const cam = { lat: 48.85, lon: 2.35, zoom: 500, lens: 'Carte', CX: 500, CY: 400, W: 1000, H: 800 };
  const bbox = flux.viewBBox(cam);
  assert.equal(bbox.length, 4);
  assert.ok(bbox.every(Number.isFinite));
  assert.ok(bbox[0] < bbox[2] && bbox[1] < bbox[3]);
  assert.equal(flux.has('lignes-france-roads'), true);
  assert.equal(flux.layer('lignes-france-waterways').fallback, 'rivers');
  assert.equal(flux.layer('lignes-france-lakes').fallback, 'lakes');
});

test('étape 9 — flux WFS réel : nbval 100/100 sur les objets français des 7 couches', { timeout: 180000 }, async () => {
  resetWfsFluxCaches();
  const zones = {
    waterways: [2.25, 48.82, 2.40, 48.90],
    lakes: [2.25, 48.82, 2.40, 48.90],
    roads: [2.30, 48.85, 2.305, 48.853],
    limites: [1.5, 48.5, 3.5, 49.2],
    limitesRegions: [1.5, 42.0, 7.0, 49.2],
    limitesEpci: [2.25, 48.82, 2.40, 48.90],
    limitesCommunes: [2.30, 48.85, 2.31, 48.86],
  };
  let totalSamples = 0;
  for (const [layerId, bbox] of Object.entries(zones)) {
    // Le service WFS public renvoie parfois un totalCount incohérent sur un
    // petit bbox (roads) : nouvel essai borné, la même assertion reste exigée.
    let result = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      resetWfsFluxCaches();
      result = await queryZone({ layerId, bbox, zoom: 500, maxObjects: 50_000 });
      if (result.features.length > 0 && result.complete === true && result.pages === 1 && result.objects < result.totalCount) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.ok(result.features.length > 0, `${layerId} : des objets français sont renvoyés`);
    assert.equal(result.complete, true, `${layerId} : lecture complète`);
    assert.equal(result.pages, 1, `${layerId} : la zone testée tient sur une seule page utile`);
    assert.ok(result.objects < result.totalCount, `${layerId} : la zone ne télécharge pas le jeu entier`);
    const firstRequest = new URL(result.request.first);
    assert.equal(firstRequest.searchParams.get('bbox'), `${bbox.join(',')},EPSG:4326`);
    assert.equal(result.matched, result.objects, `${layerId} : tous les objets de la zone sont lus`);
    for (const field of ['typeName', 'crs', 'title']) {
      assert.ok(typeof result[field] === 'string' && result[field].length > 0, `${layerId} : ${field} découvert`);
    }

    let seed = [...layerId].reduce((sum, char) => sum + char.charCodeAt(0), 0) >>> 0;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 100; i += 1) {
      const record = result.features[Math.floor(random() * result.features.length)];
      assert.ok(record && record.id && record.title, `${layerId} : objet complet`);
      assert.ok(record.geometry === 'line' || record.geometry === 'polygon', `${layerId} : jamais un point`);
      assert.ok(Array.isArray(record.parts) && record.parts.length > 0, `${layerId} : géométrie présente`);
      let vertices = 0;
      for (const part of record.parts) {
        assert.ok(Array.isArray(part) && part.length >= 2, `${layerId} : tronçon complet`);
        for (const point of part) {
          assert.ok(Array.isArray(point) && point.length >= 2, `${layerId} : sommet [lon, lat]`);
          const [lon, lat] = point;
          assert.ok(Number.isFinite(lon) && Math.abs(lon) <= 180, `${layerId} : longitude valide`);
          assert.ok(Number.isFinite(lat) && Math.abs(lat) <= 90, `${layerId} : latitude valide`);
          assert.ok(
            lon >= record.bounds[0] - 1e-6 && lon <= record.bounds[2] + 1e-6 &&
            lat >= record.bounds[1] - 1e-6 && lat <= record.bounds[3] + 1e-6,
            `${layerId} : borne du tracé`,
          );
        }
        vertices += part.length;
      }
      assert.equal(vertices, record.vertices, `${layerId} : tous les sommets comptés`);
      assert.ok(Number.isFinite(record.lengthKm) && record.lengthKm > 0, `${layerId} : longueur complète`);
      assert.ok(
        record.bounds[2] >= bbox[0] && record.bounds[0] <= bbox[2] &&
        record.bounds[3] >= bbox[1] && record.bounds[1] <= bbox[3],
        `${layerId} : objet français intersectant la zone demandée`,
      );
      assert.ok(
        record.bounds[0] >= -6 && record.bounds[2] <= 10 &&
        record.bounds[1] >= 41 && record.bounds[3] <= 52,
        `${layerId} : coordonnées en France métropolitaine`,
      );
      totalSamples += 1;
    }
  }
  assert.equal(totalSamples, 700, '100 valeurs tirées par couche × 7 couches');
});

test('étape 21 — réponse WFS streamée pour les limites : pagination adaptative, aucun objet perdu, limite chiffrée', async () => {
  const total = 12;
  const polygonFeature = (i) => ({
    type: 'Feature',
    id: `region.${i + 1}`,
    geometry: {
      type: 'Polygon',
      coordinates: [[[2 + i * 0.01, 48], [2.02 + i * 0.01, 48], [2.02 + i * 0.01, 48.02], [2 + i * 0.01, 48.02], [2 + i * 0.01, 48]]],
    },
    properties: { cleabs: `region.${i + 1}`, nom_officiel: `Région ${i + 1}` },
  });
  const all = Array.from({ length: total }, (_, i) => polygonFeature(i));
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    requests.push(parsed);
    const request = parsed.searchParams.get('request');
    if (request === 'GetCapabilities') {
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata><ows:Operation name="GetFeature">
    <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
    <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
    <ows:Constraint name="CountDefault"><ows:DefaultValue>5000</ows:DefaultValue></ows:Constraint>
  </ows:Operation></ows:OperationsMetadata>
  <FeatureType><Name>SERVICE_TEST:region_admin</Name><Title>Limites administratives - région</Title>
    <Abstract>édition 2026-12-17</Abstract><DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>
  </FeatureType>
</wfs:WFS_Capabilities>`, { status: 200, headers: { 'Content-Type': 'application/xml' } });
    }
    if (request === 'DescribeFeatureType') return new Response(SCHEMA_XML, { status: 200 });
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return new Response('<wfs:FeatureCollection numberMatched="12" numberReturned="0"/>', { status: 200 });
    }
    if (request === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 5000);
      const rows = all.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: total, numberReturned: rows.length, features: rows }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  resetWfsFluxCaches();
  const req = new Request('https://atlas.local/api/atlas/wfs-zone?layer=limites-regions&bbox=1.5,42.0,7.0,49.2&zoom=500');
  const res = await wfsZoneRoute(req, {}, { fetchImpl, clock: () => 1234, maxBytes: 160 * 1024 * 1024, targetPageBytes: 64 * 1024 });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-WFS-Stream'), '1');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.streamed, true);
  assert.equal(body.complete, true);
  assert.equal(body.objects, total);
  assert.equal(body.objectsRead, total);
  assert.equal(body.matched, total);
  assert.equal(body.geometryKind, 'line');
  assert.deepEqual(body.features.map((f) => f.id), all.map((f) => f.id));
  assert.ok(body.features.every((f) => f.geometry === 'line' && f.parts.length === 1 && f.vertices === 5));
  assert.equal(body.pages, 2, 'première page sur un objet puis page complémentaire');
  const pageRequests = requests.filter((u) => u.searchParams.get('request') === 'GetFeature' && u.searchParams.get('resultType') !== 'hits');
  assert.equal(pageRequests[0].searchParams.get('count'), '1', 'préflight sur un objet');
  assert.equal(pageRequests[1].searchParams.get('startIndex'), '1');
  assert.equal(pageRequests.reduce((sum, u) => sum + Number(u.searchParams.get('count')), 0), total, 'les tranches couvrent exactement les 12 objets');

  resetWfsFluxCaches();
  const blockedRes = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=limites-regions&bbox=1.5,42.0,7.0,49.2&zoom=500'),
    {},
    { fetchImpl, clock: () => 1234, maxBytes: 1200 },
  );
  assert.equal(blockedRes.status, 503);
  assert.equal(blockedRes.headers.get('X-WFS-Stream'), null, 'aucune réponse partielle streamée');
  const blocked = await blockedRes.json();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocked.reason, 'Plafond technique d’octets WFS atteint');
  assert.equal(blocked.blocked.limit.maxBytes, 1200);
  assert.ok(blocked.blocked.limit.estimatedBytes > 1200);
  assert.equal(blocked.blocked.matched, 12);

  resetWfsFluxCaches();
  const failingFetch = async (url) => {
    const parsed = new URL(String(url));
    if (
      parsed.searchParams.get('request') === 'GetFeature'
      && parsed.searchParams.get('resultType') !== 'hits'
      && Number(parsed.searchParams.get('startIndex') || 0) > 0
    ) {
      return new Response('panne simulee', { status: 500 });
    }
    return fetchImpl(url);
  };
  const failedRes = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=limites-regions&bbox=1.5,42.0,7.0,49.2&zoom=500'),
    {},
    { fetchImpl: failingFetch, clock: () => 1234, maxBytes: 160 * 1024 * 1024 },
  );
  assert.equal(failedRes.status, 200);
  const failed = await failedRes.json();
  assert.equal(failed.ok, false, 'une panne en cours de flux est explicite, jamais une troncature muette');
  assert.equal(failed.complete, false);
  assert.equal(failed.objects, 1);
  assert.equal(failed.matched, 12);
  assert.equal(failed.blocked.reason, 'GetFeature WFS en échec');
  assert.equal(failed.blocked.responseStatus, 500);
  assert.equal(failed.blocked.objectsRead, 1);
});

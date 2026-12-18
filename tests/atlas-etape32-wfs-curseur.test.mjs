import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

import {
  FLUX_MAX_OBJECTS,
  WFS_STREAM_MAX_PAGES,
  queryZone,
  resetWfsFluxCaches,
} from '../src/layers/franceIgn/wfsFlux.js';
import { wfsZoneRoute } from '../scripts/atlas-wfs-zone.mjs';

const CAPS = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata><ows:Operation name="GetFeature">
    <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
    <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
    <ows:Constraint name="CountDefault"><ows:DefaultValue>5000</ows:DefaultValue></ows:Constraint>
  </ows:Operation></ows:OperationsMetadata>
  <FeatureType><Name>BDTOPO_V3:troncon_de_route</Name><Title>BD TOPO® : Tronçons de route</Title>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS></FeatureType>
</wfs:WFS_Capabilities>`;

const SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2">
  <xsd:complexType name="routesType"><xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
    <xsd:element maxOccurs="1" minOccurs="0" name="cleabs" nillable="true" type="xsd:string"/>
    <xsd:element maxOccurs="1" minOccurs="0" name="geometrie" nillable="true" type="gml:CurvePropertyType"/>
  </xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType>
  <xsd:element name="troncon_de_route" substitutionGroup="gml:AbstractFeature" type="x:routesType"/>
</xsd:schema>`;

function feature(i) {
  return {
    type: 'Feature',
    id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[2.3 + i / 100, 48.85], [2.31 + i / 100, 48.86]] },
    properties: { cleabs: `route.${i}` },
  };
}

function fakeWfs({ matched = 5, failFromStart = null } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => feature(i));
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    const request = parsed.searchParams.get('request');
    if (request === 'GetCapabilities') return new Response(CAPS, { status: 200 });
    if (request === 'DescribeFeatureType') return new Response(SCHEMA, { status: 200 });
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return new Response(`<wfs:FeatureCollection numberMatched="${matched}" numberReturned="0"/>`, { status: 200 });
    }
    if (request === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 5000);
      requests.push({ start, count });
      if (failFromStart != null && start >= failFromStart) {
        return new Response('panne simulee', { status: 500 });
      }
      const slice = rows.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  return { fetchImpl, requests };
}

test('étape 32 — curseur WFS brut : tranches successives sans plafond, total vérifiable', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 5 });
  const options = { fetchImpl: server.fetchImpl, clock: () => 1000, pageSize: 2, slicePages: 2 };
  const first = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500&startIndex=0'),
    {},
    options,
  );
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('X-WFS-Mode'), 'raw-relay');
  const firstBody = await first.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.chunked, true);
  assert.equal(firstBody.startIndex, 0);
  assert.equal(firstBody.matched, 5);
  assert.equal(firstBody.objects, 4);
  assert.equal(firstBody.features.length, 4);
  assert.equal(firstBody.pages, 2);
  assert.equal(firstBody.done, false);
  assert.equal(firstBody.nextStartIndex, 4);

  const second = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500&startIndex=4'),
    {},
    options,
  );
  const secondBody = await second.json();
  assert.equal(secondBody.ok, true);
  assert.equal(secondBody.startIndex, 4);
  assert.equal(secondBody.features.length, 1);
  assert.equal(secondBody.objects, 1);
  assert.equal(secondBody.matched, 5);
  assert.equal(secondBody.pages, 1);
  assert.equal(secondBody.done, true);
  assert.equal(secondBody.nextStartIndex, null);
  assert.deepEqual(firstBody.features.concat(secondBody.features).map((f) => f.id), ['route.0', 'route.1', 'route.2', 'route.3', 'route.4']);
});

test('étape 32 — curseur WFS brut : échec en cours de tranche nommé et chiffré, startIndex invalide refusé', async () => {
  resetWfsFluxCaches();
  const failing = fakeWfs({ matched: 5, failFromStart: 2 });
  const failedRes = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500&startIndex=0'),
    {},
    { fetchImpl: failing.fetchImpl, clock: () => 1000, pageSize: 2, slicePages: 2 },
  );
  assert.equal(failedRes.status, 200);
  const failed = await failedRes.json();
  assert.equal(failed.ok, false);
  assert.equal(failed.complete, false);
  assert.equal(failed.chunked, true);
  assert.equal(failed.startIndex, 0);
  assert.equal(failed.done, false);
  assert.equal(failed.nextStartIndex, null);
  assert.equal(failed.matched, 5);
  assert.equal(failed.blocked.reason, 'GetFeature WFS en échec');
  assert.equal(failed.blocked.responseStatus, 500);
  assert.equal(failed.blocked.objectsRead, 2);
  assert.ok(failed.blocked.bytes >= 0 && failed.blocked.latencyMs >= 0);

  const invalid = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500&startIndex=abc'),
    {},
  );
  assert.equal(invalid.status, 400);

  resetWfsFluxCaches();
  const misaligned = fakeWfs({ matched: 5 });
  const misalignedRes = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500&startIndex=1'),
    {},
    { fetchImpl: misaligned.fetchImpl, clock: () => 1000, pageSize: 2, slicePages: 2 },
  );
  const misalignedBody = await misalignedRes.json();
  assert.equal(misalignedBody.ok, false);
  assert.equal(misalignedBody.blocked.reason, 'Curseur WFS brut désaligné');
});

function loadFront(fetchImpl) {
  const code = readFileSync('public/atlas/wfs-flux.js', 'utf8');
  const sandbox = {
    window: {},
    URLSearchParams,
    fetch: fetchImpl,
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
  return sandbox.window.ATLAS_WFS_FLUX;
}

test('étape 32 — front : enchaîne les tranches curseur, assemble 100 % et vérifie features.length === matched', async () => {
  const urls = [];
  const chunk = (features, extra) => new Response(JSON.stringify({
    ok: true,
    rawRelay: true,
    chunked: true,
    geometryKind: 'line',
    matched: 5,
    features,
    pages: 2,
    bytes: 100,
    latencyMs: 10,
    fetchedAt: '2026-12-17T18:00:00.000Z',
    source: { name: 'IGN WFS', endpoint: 'https://data.geopf.fr/wfs', license: 'Licence Ouverte 2.0' },
    ...extra,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const flux = loadFront(async (url) => {
    urls.push(String(url));
    if (String(url).includes('startIndex=0')) {
      return chunk([feature(0), feature(1), feature(2), feature(3)], { nextStartIndex: 4, done: false, startIndex: 0 });
    }
    assert.match(String(url), /startIndex=4/);
    return chunk([feature(4)], { nextStartIndex: null, done: true, startIndex: 4 });
  });
  const snapshot = await flux.read('lignes-france-roads', { zoom: 500 }, { bbox: [2.3, 48.85, 2.4, 48.89] });
  assert.equal(urls.length, 2);
  assert.equal(snapshot.count, 5);
  assert.equal(snapshot.records.length, 5);
  assert.equal(snapshot.meta.complete, true);
  assert.equal(snapshot.meta.matched, 5);
  assert.equal(snapshot.meta.pages, 4);
  assert.equal(snapshot.meta.bytes, 200);
  assert.equal(snapshot.meta.chunks, 2);
  assert.equal(snapshot.records[0].parts.length, 1);
  assert.ok(Array.isArray(snapshot.records[0].bounds));

  const incomplete = loadFront(async () => chunk([feature(0), feature(1), feature(2), feature(3)], { nextStartIndex: null, done: true }));
  await assert.rejects(
    () => incomplete.read('lignes-france-roads', { zoom: 500 }, { bbox: [2.3, 48.85, 2.4, 48.89] }),
    (error) => {
      assert.match(error.message, /Pagination WFS incomplète/);
      assert.equal(error.blocked.matched, 5);
      assert.equal(error.blocked.objectsRead, 4);
      assert.equal(error.blocked.response, 'features=4 · matched=5');
      return true;
    },
  );
});

test('étape 53 — curseur WFS générique : tranches complètes, aucun plafond interne par défaut', async () => {
  resetWfsFluxCaches();
  assert.equal(FLUX_MAX_OBJECTS, Number.MAX_SAFE_INTEGER);
  assert.equal(WFS_STREAM_MAX_PAGES, Number.MAX_SAFE_INTEGER);
  const server = fakeWfs({ matched: 5003 });
  const options = { layerId: 'roads', bbox: [2.3, 48.85, 2.4, 48.89], fetchImpl: server.fetchImpl, clock: () => 1000, startIndex: 0, slicePages: 1 };
  const first = await queryZone(options);
  assert.equal(first.chunked, true);
  assert.equal(first.complete, false);
  assert.equal(first.done, false);
  assert.equal(first.objectsRead, 5000);
  assert.equal(first.matched, 5003);
  assert.equal(first.nextStartIndex, 5000);
  assert.equal(first.pages, 1);
  const second = await queryZone({ ...options, startIndex: first.nextStartIndex });
  assert.equal(second.chunked, true);
  assert.equal(second.complete, true);
  assert.equal(second.done, true);
  assert.equal(second.objectsRead, 3);
  assert.equal(second.matched, 5003);
  assert.equal(second.nextStartIndex, null);
  assert.equal(first.objectsRead + second.objectsRead, 5003);
});

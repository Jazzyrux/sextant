import assert from 'node:assert/strict';
import test from 'node:test';

import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';
import { chargerWfsZoneComplet } from '../scripts/atlas-simulation.mjs';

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

function fakeWfs({ matched = 5, failFromStart = null, emptyFromStart = null } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => feature(i));
  const requests = [];
  let ticks = 0;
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
      if (failFromStart != null && start >= failFromStart) return new Response('panne simulee', { status: 500 });
      const slice = emptyFromStart != null && start >= emptyFromStart ? [] : rows.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  return { fetchImpl, requests, clock: () => { ticks += 1; return 1000 + ticks; } };
}

test('étape 33 — simulation WFS : le chargeur enchaîne les tranches curseur et assemble tout', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 5 });
  const result = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    env: {},
    options: { fetchImpl: server.fetchImpl, clock: server.clock, pageSize: 2, slicePages: 2 },
  });
  assert.equal(result.status, 200);
  const body = result.body;
  assert.equal(body.ok, true);
  assert.equal(body.rawRelay, true);
  assert.equal(body.chunked, true);
  assert.equal(body.complete, true);
  assert.equal(body.matched, 5);
  assert.equal(body.objects, 5);
  assert.equal(body.objectsRead, 5);
  assert.equal(body.features.length, 5);
  assert.equal(body.chunks, 2);
  assert.equal(body.pages, 3);
  assert.equal(body.done, true);
  assert.equal(body.nextStartIndex, null);
  assert.ok(body.bytes > 0);
  assert.ok(body.latencyMs >= 0);
  assert.deepEqual(body.features.map((entry) => entry.id), ['route.0', 'route.1', 'route.2', 'route.3', 'route.4']);
  assert.deepEqual(server.requests.sort((a, b) => a.start - b.start).map((entry) => entry.start), [0, 2, 4]);
});

test('étape 33 — simulation WFS : une tranche en échec produit un blocage nommé et chiffré', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 5, failFromStart: 4 });
  const result = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    env: {},
    options: { fetchImpl: server.fetchImpl, clock: server.clock, pageSize: 2, slicePages: 2 },
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.ok, false);
  assert.match(result.body.blocked.reason, /^Tranche WFS 2 en échec : /);
  assert.match(result.body.blocked.reason, /GetFeature WFS en échec/);
  assert.equal(result.body.blocked.responseStatus, 500);
  assert.equal(result.body.blocked.objectsRead, 4);
  assert.equal(result.body.blocked.matched, 5);
  assert.equal(result.body.blocked.pages, 2);
  assert.ok(result.body.blocked.bytes > 0);
});

test('étape 33 — simulation WFS : une tranche manquante est refusée par le contrôle features === matched', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 5, emptyFromStart: 4 });
  const result = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    env: {},
    options: { fetchImpl: server.fetchImpl, clock: server.clock, pageSize: 2, slicePages: 2 },
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.blocked.reason, 'Pagination WFS incomplète : nombre d’objets reçus différent du nombre annoncé');
  assert.equal(result.body.blocked.response, 'features=4 · matched=5');
  assert.equal(result.body.blocked.objectsRead, 4);
  assert.equal(result.body.blocked.matched, 5);
  assert.equal(result.body.blocked.pages, 3);
});

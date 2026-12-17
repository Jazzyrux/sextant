import assert from 'node:assert/strict';
import test from 'node:test';

import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';
import { resetZoneFluxCaches, queryZoneFlux } from '../src/layers/franceIgn/zoneFlux.js';
import { wfsZoneRoute } from '../scripts/atlas-wfs-zone.mjs';
import { pointDeFeature } from '../src/layers/atlas/simulationPrimitives.js';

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

const CAPS_COMMUNE = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata><ows:Operation name="GetFeature">
    <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
    <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
    <ows:Constraint name="CountDefault"><ows:DefaultValue>7</ows:DefaultValue></ows:Constraint>
  </ows:Operation></ows:OperationsMetadata>
  <FeatureType><Name>SERVICE_TEST:commune_libre</Name><Title>Limites administratives mises a jour en continu - commune</Title>
    <Abstract>Limites administratives mises a jour en continu (ADMIN EXPRESS) - commune ; édition 2026-12-15</Abstract>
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

test('étape 30 — WFS roads : relais brut multi-pages sans plafond applicatif caché', async () => {
  resetWfsFluxCaches();
  const rows = Array.from({ length: 5 }, (_, i) => ({
    type: 'Feature',
    id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[2.3 + i / 100, 48.85], [2.31 + i / 100, 48.86]] },
    properties: { cleabs: `route.${i}` },
  }));
  const pageRequests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    const request = parsed.searchParams.get('request');
    if (request === 'GetCapabilities') return new Response(CAPS, { status: 200 });
    if (request === 'DescribeFeatureType') return new Response(SCHEMA, { status: 200 });
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return new Response('<wfs:FeatureCollection numberMatched="5" numberReturned="0"/>', { status: 200 });
    }
    if (request === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 5000);
      pageRequests.push({ start, count });
      const slice = rows.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: 5, numberReturned: slice.length, features: slice }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  const res = await wfsZoneRoute(
    new Request('https://atlas.local/api/atlas/wfs-zone?layer=roads&bbox=2.3,48.85,2.4,48.89&zoom=500'),
    {},
    { fetchImpl, clock: () => 1000, pageSize: 2, pageConcurrency: 2, maxObjects: 1, maxPages: 1 },
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-WFS-Mode'), 'raw-relay');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.rawRelay, true);
  assert.equal(body.matched, 5);
  assert.equal(body.objects, 5);
  assert.equal(body.objectsRead, 5);
  assert.equal(body.complete, true);
  assert.equal(body.features.length, 5);
  assert.equal(body.pages, 3);
  assert.deepEqual(pageRequests.sort((a, b) => a.start - b.start).map((p) => p.start), [0, 2, 4]);
  assert.equal(body.features[0].geometry.type, 'LineString');
});

test('étape 30 — pointDeFeature lit les géométries GeoJSON brutes du relais WFS', () => {
  const point = pointDeFeature({ geometry: { type: 'LineString', coordinates: [[2, 48], [4, 50]] } });
  assert.deepEqual(point, { lat: 49, lon: 3 });
  const multipoint = pointDeFeature({ geometry: { type: 'MultiLineString', coordinates: [[[1, 47], [2, 48]], [[3, 49], [4, 50]]] } });
  assert.deepEqual(multipoint, { lat: 48.5, lon: 2.5 });
});

test('étape 30 — DVF absent : source, URL testée et réponse 404 exacte dans le blocage', async () => {
  resetZoneFluxCaches();
  const bbox = [1, 1, 2, 2];
  const commune = {
    type: 'Feature',
    id: 'commune.99999',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [0, 3], [0, 0]]] },
    properties: { code_insee: '99999', nom_officiel: 'Commune test', code_insee_du_departement: '99' },
  };
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname === '/geo-dvf/latest/csv/') {
      return new Response('<a href="/geo-dvf/latest/csv/2024/">2024/</a><a href="/geo-dvf/latest/csv/2025/">2025/</a>');
    }
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname.startsWith('/geo-dvf/latest/csv/')) {
      return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    }
    if (parsed.hostname === 'geo.api.gouv.fr') {
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return new Response(CAPS_COMMUNE, { status: 200 });
    if (parsed.searchParams.get('request') === 'DescribeFeatureType') return new Response(SCHEMA, { status: 200 });
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [commune] }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'dvf', bbox, zoom: 500, fetchImpl, clock: () => 2000, cache: new Map() }),
    (error) => {
      assert.equal(error?.details?.reason, 'DVF non publié pour cette zone');
      assert.equal(error?.details?.responseStatus, 404);
      assert.match(error?.details?.request || '', /\/geo-dvf\/latest\/csv\/2025\/communes\/99\/99999\.csv$/);
      assert.match(error?.details?.response || '', /HTTP 404/);
      assert.match(error?.details?.response || '', /Livre foncier/);
      assert.match(error?.details?.response || '', /data\.gouv\.fr\/fr\/datasets\/demandes-de-valeurs-foncieres/);
      return true;
    },
  );
});

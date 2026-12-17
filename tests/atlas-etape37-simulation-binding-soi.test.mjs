import assert from 'node:assert/strict';
import test from 'node:test';

import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';
import { EXTRACTEURS } from '../src/layers/atlas/simulationEngine.js';
import { primitiveMaille } from '../src/layers/atlas/simulationPrimitives.js';
import {
  agregerFeaturesWfs,
  chargerWfsZoneAgrege,
  creerTransportTranchesWfsWorker,
  resoudreBindingSoi,
  simulationRoute,
} from '../scripts/atlas-simulation.mjs';

const BBOX = [2.3, 48.85, 2.4, 48.89];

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

function feature(i, lon = 2.31 + (i % 7) * 0.012, lat = 48.856 + (i % 5) * 0.006) {
  return {
    type: 'Feature',
    id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[lon, lat], [lon + 0.001, lat + 0.001]] },
    properties: { cleabs: `route.${i}` },
  };
}

function fakeWfs({ rows, matched = rows.length }) {
  let ticks = 0;
  const fetchImpl = async (url) => {
    ticks += 1;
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
      const slice = rows.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  return { fetchImpl, clock: () => 1000 + ticks * 10 };
}

test('étape 37 — binding de service vers soi : ctx.exports.default prioritaire, repli WORKER_SELF_REFERENCE', async () => {
  const loopback = { fetch: async () => new Response('{}') };
  const envSelf = { WORKER_SELF_REFERENCE: { fetch: async () => new Response('{}') } };
  assert.equal(resoudreBindingSoi({}, { workerContext: { exports: { default: loopback } } }), loopback);
  assert.equal(resoudreBindingSoi(envSelf, {}), envSelf.WORKER_SELF_REFERENCE);
  assert.equal(resoudreBindingSoi({}, {}), null);

  const transport = creerTransportTranchesWfsWorker({
    request: new Request('https://exemple.test/api/atlas/simulation?cas=ATL-02352'),
    type: 'charge_voirie',
    binding: {
      fetch: async (request) => {
        const url = new URL(request.url);
        assert.equal(url.pathname, '/api/atlas/simulation');
        assert.equal(url.searchParams.get('wfsOnly'), '1');
        assert.equal(url.searchParams.get('wfsAggregate'), '1');
        assert.equal(url.searchParams.get('wfsGrille'), '6');
        assert.equal(url.searchParams.get('wfsStartIndex'), '12000');
        assert.equal(url.searchParams.get('wfsLayer'), 'roads');
        return Response.json({ ok: true, statut: 'tranche' });
      },
    },
    agreger: true,
    grille: 6,
  });
  const result = await transport({ layer: 'roads', bbox: BBOX.join(','), startIndex: 12000 });
  assert.equal(result.status, 200);
  assert.equal(result.body.statut, 'tranche');
});

test('étape 37 — agrégat par tranche : cellules, exemples et totaux identiques au chemin direct', async () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({
    ...feature(i),
    properties: { ...feature(i).properties, adresses: (i % 4) + 1 },
  }));
  const directGrid = primitiveMaille({ ban: rows }, BBOX, { colonnes: 5, lignes: 5, extracteurs: EXTRACTEURS });

  const tranches = [rows.slice(0, 5), rows.slice(5, 10), rows.slice(10)];
  const result = await chargerWfsZoneAgrege({
    layer: 'ban',
    bbox: BBOX,
    colonnes: 5,
    env: {},
    options: {},
    chargerTranche: async (params) => {
      const rowsTranche = tranches[Number(params.startIndex) / 5] || [];
      const agregat = agregerFeaturesWfs({ layer: 'ban', features: rowsTranche, bbox: BBOX, colonnes: 5 });
      const index = Number(params.startIndex) / 5;
      const done = index >= tranches.length - 1;
      const objects = rowsTranche.length;
      return {
        status: 200,
        body: {
          ok: true,
          wfsOnly: true,
          wfsAggregate: true,
          agregat: true,
          statut: 'tranche',
          wfsLayer: 'ban',
          startIndex: params.startIndex,
          nextStartIndex: done ? null : Number(params.startIndex) + 5,
          done,
          matched: rows.length,
          objects,
          objectsRead: objects,
          pages: 1,
          bytes: 100,
          latencyMs: 1,
          chunked: true,
          complete: true,
          rawRelay: true,
          grille: { colonnes: 5, lignes: 5 },
          cellules: agregat.cellules,
          horsBbox: agregat.horsBbox,
          request: { first: 'x', last: `t${index}` },
        },
      };
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.objects, rows.length);
  assert.equal(result.body.objectsRead, rows.length);
  assert.equal(result.body.chunks, 3);
  assert.equal(result.body.done, true);
  assert.equal(result.body.features.length, directGrid.cellules.filter((cell) => cell.total > 0).length + (directGrid.horsBbox.ban > 0 ? 1 : 0));

  const pseudoGrid = primitiveMaille({ ban: result.body.features }, BBOX, { colonnes: 5, lignes: 5, extracteurs: EXTRACTEURS });
  assert.equal(pseudoGrid.totalFeatures, directGrid.totalFeatures);
  assert.equal(pseudoGrid.total.ban, directGrid.total.ban);
  assert.equal(pseudoGrid.totalFeatures, rows.length);
  assert.deepEqual(pseudoGrid.horsBbox, directGrid.horsBbox);
  for (let i = 0; i < directGrid.cellules.length; i += 1) {
    const attendu = directGrid.cellules[i];
    const obtenu = pseudoGrid.cellules[i];
    assert.deepEqual(obtenu.metriques, attendu.metriques, `métriques maille ${i}`);
    assert.deepEqual(obtenu.exemples, attendu.exemples, `exemples maille ${i}`);
    assert.equal(obtenu.total, attendu.total, `total maille ${i}`);
  }
});

test('étape 37 — mode tranche agrégé : réponse compacte sans features brutes, compteurs conservés', async () => {
  resetWfsFluxCaches();
  const rows = Array.from({ length: 12 }, (_, i) => feature(i));
  const server = fakeWfs({ rows });
  const url = new URL('https://atlas.local/api/atlas/simulation');
  url.searchParams.set('type', 'charge_voirie');
  url.searchParams.set('bbox', BBOX.join(','));
  url.searchParams.set('wfsOnly', '1');
  url.searchParams.set('wfsLayer', 'roads');
  url.searchParams.set('wfsStartIndex', '0');
  url.searchParams.set('wfsAggregate', '1');
  url.searchParams.set('wfsGrille', '5');
  const res = await simulationRoute(new Request(url), {}, {
    fetchImpl: server.fetchImpl,
    pageSize: 2,
    slicePages: 2,
    clock: server.clock,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.agregat, true);
  assert.equal(body.wfsAggregate, true);
  assert.equal(body.features, undefined);
  assert.equal(body.objects, 4);
  assert.equal(body.matched, 12);
  assert.equal(body.nextStartIndex, 4);
  assert.equal(body.done, false);
  assert.deepEqual(body.grille, { colonnes: 5, lignes: 5 });
  assert.ok(Array.isArray(body.cellules) && body.cellules.length > 0);
  const attendu = agregerFeaturesWfs({ layer: 'roads', features: rows.slice(0, 4), bbox: BBOX, colonnes: 5 });
  assert.deepEqual(body.cellules, attendu.cellules);
  assert.equal(body.horsBbox, attendu.horsBbox);
});

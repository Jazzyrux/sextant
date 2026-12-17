import assert from 'node:assert/strict';
import test from 'node:test';

import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';
import { chargerWfsZoneComplet, simulationRoute } from '../scripts/atlas-simulation.mjs';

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

function fakeWfs({ matched = 12, failFromStart = null } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => feature(i));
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
      if (failFromStart != null && start >= failFromStart) return new Response('panne simulee', { status: 500 });
      const slice = rows.slice(start, start + count);
      return new Response(JSON.stringify({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice }), { status: 200 });
    }
    return new Response('absent', { status: 404 });
  };
  return { fetchImpl, clock: () => 1000 + ticks * 10 };
}

test('étape 35 — simulation wfsOnly : une tranche par invocation, état et compteurs exposés', async () => {
  resetWfsFluxCaches();
  const server = fakeWfs({ matched: 12 });
  const url = new URL('https://atlas.local/api/atlas/simulation');
  url.searchParams.set('type', 'charge_voirie');
  url.searchParams.set('bbox', '2.3,48.85,2.4,48.89');
  url.searchParams.set('wfsOnly', '1');
  url.searchParams.set('wfsLayer', 'roads');
  url.searchParams.set('wfsStartIndex', '0');
  const res = await simulationRoute(new Request(url), {}, {
    fetchImpl: server.fetchImpl,
    pageSize: 2,
    slicePages: 2,
    clock: server.clock,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.wfsOnly, true);
  assert.equal(body.statut, 'tranche');
  assert.equal(body.type, 'charge_voirie');
  assert.equal(body.wfsLayer, 'roads');
  assert.deepEqual(body.wfsLayers, ['roads']);
  assert.equal(body.startIndex, 0);
  assert.equal(body.nextStartIndex, 4);
  assert.equal(body.done, false);
  assert.equal(body.matched, 12);
  assert.equal(body.objects, 4);
  assert.equal(body.pages, 2);
  assert.ok(body.bytes > 0);
  assert.ok(body.latencyMs >= 0);
  assert.deepEqual(body.features.map((entry) => entry.id), ['route.0', 'route.1', 'route.2', 'route.3']);

  const invalidStart = new URL('https://atlas.local/api/atlas/simulation');
  invalidStart.searchParams.set('type', 'charge_voirie');
  invalidStart.searchParams.set('bbox', '2.3,48.85,2.4,48.89');
  invalidStart.searchParams.set('wfsOnly', '1');
  invalidStart.searchParams.set('wfsStartIndex', 'abc');
  const invalidRes = await simulationRoute(new Request(invalidStart), {});
  assert.equal(invalidRes.status, 400);
  assert.equal((await invalidRes.json()).blocked.code, 'wfs_start_index_invalide');

  const badLayer = new URL('https://atlas.local/api/atlas/simulation');
  badLayer.searchParams.set('type', 'charge_voirie');
  badLayer.searchParams.set('bbox', '2.3,48.85,2.4,48.89');
  badLayer.searchParams.set('wfsOnly', '1');
  badLayer.searchParams.set('wfsLayer', 'inconnue');
  const badLayerRes = await simulationRoute(new Request(badLayer), {});
  assert.equal(badLayerRes.status, 400);
  assert.equal((await badLayerRes.json()).blocked.code, 'wfs_layer_inconnue');

  resetWfsFluxCaches();
  const failing = fakeWfs({ matched: 12, failFromStart: 0 });
  const failedRes = await simulationRoute(new Request(url), {}, {
    fetchImpl: failing.fetchImpl,
    pageSize: 2,
    slicePages: 2,
    clock: failing.clock,
  });
  assert.equal(failedRes.status, 503);
  const failed = await failedRes.json();
  assert.equal(failed.ok, false);
  assert.equal(failed.wfsOnly, true);
  assert.equal(failed.statut, 'bloque');
  assert.equal(failed.blocked.reason, 'GetFeature WFS en échec');
  assert.equal(failed.blocages[0].source, 'wfs-zone:roads');
  assert.equal(failed.blocages[0].code, 'source_bloquee');
  assert.equal(failed.blocages[0].chiffres.responseStatus, 500);
});

test('étape 35 — coupure après N sous-requêtes : l’enchaînement par invocations égale le mode direct', async () => {
  const bbox = [2.3, 48.85, 2.4, 48.89];
  const budget = 6;
  const server = fakeWfs({ matched: 12 });

  resetWfsFluxCaches();
  let directUsed = 0;
  const limitedOneInvocation = async (...args) => {
    directUsed += 1;
    if (directUsed > budget) throw new Error('Too many subrequests by single Worker invocation');
    return server.fetchImpl(...args);
  };
  const coupe = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox,
    env: {},
    options: { fetchImpl: limitedOneInvocation, pageSize: 2, slicePages: 2, clock: server.clock },
  });
  assert.equal(coupe.status, 503);
  assert.equal(coupe.body.ok, false);
  assert.match(coupe.body.blocked.reason, /^Tranche WFS 2 en échec/);
  assert.ok(directUsed > budget, 'la coupure intervient après le quota de sous-requêtes');

  resetWfsFluxCaches();
  let invocations = 0;
  const usages = [];
  const enChaine = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox,
    env: {},
    options: {},
    chargerTranche: async (params) => {
      invocations += 1;
      resetWfsFluxCaches();
      let used = 0;
      const budgeted = async (...args) => {
        used += 1;
        if (used > budget) throw new Error('Too many subrequests by single Worker invocation');
        return server.fetchImpl(...args);
      };
      const chunkUrl = new URL('https://atlas.local/api/atlas/simulation');
      chunkUrl.searchParams.set('type', 'charge_voirie');
      chunkUrl.searchParams.set('bbox', params.bbox);
      chunkUrl.searchParams.set('wfsOnly', '1');
      chunkUrl.searchParams.set('wfsLayer', params.layer);
      chunkUrl.searchParams.set('wfsStartIndex', String(params.startIndex));
      const res = await simulationRoute(new Request(chunkUrl), {}, {
        fetchImpl: budgeted,
        pageSize: 2,
        slicePages: 2,
        clock: server.clock,
      });
      const body = await res.json();
      usages.push(used);
      return { status: res.status, body };
    },
  });
  assert.equal(invocations, 3);
  assert.ok(usages.every((used) => used <= budget), `usages ${usages.join(',')} sous quota ${budget}`);
  assert.equal(enChaine.status, 200);
  assert.equal(enChaine.body.ok, true);
  assert.equal(enChaine.body.matched, 12);
  assert.equal(enChaine.body.objects, 12);
  assert.equal(enChaine.body.objectsRead, 12);
  assert.equal(enChaine.body.features.length, 12);
  assert.equal(enChaine.body.pages, 6);
  assert.equal(enChaine.body.chunks, 3);
  assert.equal(enChaine.body.done, true);
  assert.equal(enChaine.body.nextStartIndex, null);
  assert.deepEqual(enChaine.body.features.map((entry) => entry.id), Array.from({ length: 12 }, (_, i) => `route.${i}`));

  resetWfsFluxCaches();
  const direct = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox,
    env: {},
    options: { fetchImpl: server.fetchImpl, pageSize: 2, slicePages: 2, clock: server.clock },
  });
  assert.equal(direct.status, 200);
  for (const key of ['ok', 'rawRelay', 'chunked', 'complete', 'matched', 'objects', 'objectsRead', 'pages', 'bytes', 'chunks', 'done', 'nextStartIndex']) {
    assert.equal(enChaine.body[key], direct.body[key], `compteur ${key}`);
  }
  assert.deepEqual(enChaine.body.features.map((entry) => entry.id), direct.body.features.map((entry) => entry.id));
});

test('étape 35 — curseur bloqué : un nextStartIndex non progressif est refusé et nommé', async () => {
  const result = await chargerWfsZoneComplet({
    layer: 'roads',
    bbox: [2.3, 48.85, 2.4, 48.89],
    env: {},
    options: {},
    chargerTranche: async () => ({
      status: 200,
      body: {
        ok: true,
        rawRelay: true,
        chunked: true,
        startIndex: 0,
        nextStartIndex: 0,
        done: false,
        matched: 5,
        pages: 1,
        bytes: 10,
        latencyMs: 1,
        features: [feature(0)],
      },
    }),
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.blocked.reason, 'Curseur WFS non progressif : nextStartIndex ne progresse pas');
  assert.equal(result.body.blocked.objectsRead, 1);
  assert.equal(result.body.blocked.matched, 5);
  assert.equal(result.body.blocked.response, 'startIndex=0 · nextStartIndex=0');
});

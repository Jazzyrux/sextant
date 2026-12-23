import assert from 'node:assert/strict';
import test from 'node:test';

import { resoudreBbox } from '../scripts/atlas-simulation.mjs';
import { resetZoneFluxCaches, queryZoneFlux } from '../src/layers/franceIgn/zoneFlux.js';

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
  <xsd:complexType name="communeType"><xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
    <xsd:element maxOccurs="1" minOccurs="0" name="code_insee" nillable="true" type="xsd:string"/>
    <xsd:element maxOccurs="1" minOccurs="0" name="nom_officiel" nillable="true" type="xsd:string"/>
    <xsd:element maxOccurs="1" minOccurs="0" name="code_insee_du_departement" nillable="true" type="xsd:string"/>
  </xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType>
  <xsd:element name="commune" substitutionGroup="gml:AbstractFeature" type="x:communeType"/>
</xsd:schema>`;

const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

test('étape 31 — BOAMP Haute-Marne : bbox départementale dynamique couvre Saint-Dizier', async () => {
  const geoFetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/departements/52') {
      return jsonResponse({ nom: 'Haute-Marne', code: '52', chefLieu: '52121' });
    }
    if (parsed.pathname === '/communes/52121') {
      return jsonResponse({ nom: 'Chaumont', code: '52121', centre: { type: 'Point', coordinates: [5.14, 48.11] } });
    }
    if (parsed.pathname === '/departements/52/communes' || (parsed.pathname === '/communes' && parsed.searchParams.get('codeDepartement') === '52')) {
      return jsonResponse([
        { nom: 'Chaumont', code: '52121', centre: { type: 'Point', coordinates: [5.14, 48.11] } },
        { nom: 'Langres', code: '52269', centre: { type: 'Point', coordinates: [5.33, 47.86] } },
        { nom: 'Saint-Dizier', code: '52448', centre: { type: 'Point', coordinates: [4.9399, 48.6319] } },
        { nom: 'Bourbonne-les-Bains', code: '52060', centre: { type: 'Point', coordinates: [5.87, 47.95] } },
      ]);
    }
    return new Response('absent', { status: 404 });
  };
  const resolved = await resoudreBbox({
    zoneLabel: 'Département de la Haute-Marne (52)',
    niveau: 'departement',
    options: { fetchImpl: geoFetch },
    bboxDepartementale: true,
  });
  assert.equal(resolved.ok, true);
  const [west, south, east, north] = resolved.bbox;
  assert.ok(resolved.bbox.every(Number.isFinite));
  assert.ok(west <= 4.9399 && east >= 4.9399, 'longitude de Saint-Dizier dans la bbox');
  assert.ok(north >= 48.6319, 'latitude de Saint-Dizier dans la bbox');
  assert.ok(north > 48.4465, 'la bbox dépasse l’ancien carré du chef-lieu (nord 48,4465)');
  assert.ok(south <= 47.95 && north >= 48.6319);
  const sansLarge = await resoudreBbox({
    zoneLabel: 'Département de la Haute-Marne (52)',
    niveau: 'departement',
    options: { fetchImpl: geoFetch },
  });
  assert.ok(sansLarge.ok);
  assert.ok(sansLarge.bbox[3] < 48.5, 'hors couches zonales, la bbox reste le carré du chef-lieu');
});

test('étape 31 — BOAMP : sans centres de communes, la bbox garde le repli autour du chef-lieu', async () => {
  const geoFetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/departements/39') {
      return jsonResponse({ nom: 'Jura', code: '39', chefLieu: '39300' });
    }
    if (parsed.pathname === '/communes/39300') {
      return jsonResponse({ nom: 'Lons-le-Saunier', code: '39300', centre: { type: 'Point', coordinates: [5.55, 46.675] } });
    }
    if (parsed.pathname === '/departements/39/communes' || (parsed.pathname === '/communes' && parsed.searchParams.get('codeDepartement') === '39')) return jsonResponse([]);
    return new Response('absent', { status: 404 });
  };
  const resolved = await resoudreBbox({
    zoneLabel: 'Département du Jura (39)',
    niveau: 'departement',
    options: { fetchImpl: geoFetch },
  });
  assert.equal(resolved.ok, true);
  const [west, south, east, north] = resolved.bbox;
  assert.ok(west < 5.55 && east > 5.55 && south < 46.675 && north > 46.675);
  assert.ok(east - west > 0.9, 'largeur du repli départemental autour du chef-lieu');
  assert.ok(north - south > 0.6, 'hauteur du repli départemental autour du chef-lieu');
});

test('étape 31 — DVF 57 : le blocage nomme les sources officielles testées et leurs réponses', async () => {
  resetZoneFluxCaches();
  const bbox = [6.1, 49.05, 6.25, 49.15];
  const commune = {
    type: 'Feature',
    id: 'commune.57463',
    geometry: { type: 'Polygon', coordinates: [[[6, 49], [6.3, 49], [6.3, 49.2], [6, 49.2], [6, 49]]] },
    properties: { code_insee: '57463', nom_officiel: 'Metz', code_insee_du_departement: '57' },
  };
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname === '/geo-dvf/latest/csv/') {
      return new Response('<a href="/geo-dvf/latest/csv/2024/">2024/</a><a href="/geo-dvf/latest/csv/2025/">2025/</a>');
    }
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname.startsWith('/geo-dvf/latest/csv/')) {
      return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    }
    if (parsed.hostname === 'geo.api.gouv.fr' && parsed.pathname.endsWith('/communes')) {
      return jsonResponse({ type: 'FeatureCollection', features: [] });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return new Response(CAPS_COMMUNE, { status: 200 });
    if (parsed.searchParams.get('request') === 'DescribeFeatureType') return new Response(SCHEMA, { status: 200 });
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonResponse({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [commune] });
    }
    return new Response('absent', { status: 404 });
  };
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'dvf', bbox, zoom: 500, fetchImpl, clock: () => 2000, cache: new Map() }),
    (error) => {
      const details = error?.details || {};
      assert.equal(details.reason, 'DVF non publié pour cette zone');
      assert.match(details.sourceUrl || '', /data\.gouv\.fr\/fr\/datasets\/demandes-de-valeurs-foncieres/);
      assert.match(details.explication || '', /Livre foncier ou régime local/);
      assert.ok(Array.isArray(details.sourcesTestees) && details.sourcesTestees.length >= 6);
      const cerema = details.sourcesTestees.find((entry) => /DVF\+/.test(entry.source));
      assert.ok(cerema, 'source DVF+ Cerema présente');
      assert.match(cerema.url, /apidf-preprod\.cerema\.fr\/dvf_opendata\/mutations/);
      assert.match(cerema.reponse, /count.*0/);
      assert.match(cerema.reponse, /54395.*33433/);
      const compilation = details.sourcesTestees.find((entry) => /Compilation/.test(entry.source));
      assert.ok(compilation, 'compilation non officielle nommée');
      assert.match(compilation.reponse, /664/);
      return true;
    },
  );
});

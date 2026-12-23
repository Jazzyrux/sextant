import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

import {
  queryBanIndex,
  queryZoneFlux,
  resetZoneFluxCaches,
  ZoneFluxError,
} from '../src/layers/franceIgn/zoneFlux.js';
import {
  discoverZoneSources,
  resetZoneDiscoveryCaches,
} from '../src/layers/franceIgn/zoneDiscovery.js';
import {
  zoneFluxRoute,
  zoneSourcesRoute,
} from '../scripts/atlas-zone-flux.mjs';

const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const xmlRes = (value, status = 200) => new Response(value, {
  status,
  headers: { 'Content-Type': 'application/xml' },
});

function capsXml(featureTypes, {
  countDefault = 7,
  outputFormats = ['application/json'],
  href = 'https://exemple.test/wfs',
} = {}) {
  const types = featureTypes.map((ft) => `<FeatureType>
    <Name>${ft.name}</Name>
    <Title>${ft.title}</Title>
    <Abstract>${ft.abstract || ''}</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>
    ${ft.bbox ? `<ows:WGS84BoundingBox><ows:LowerCorner>${ft.bbox[0]} ${ft.bbox[1]}</ows:LowerCorner><ows:UpperCorner>${ft.bbox[2]} ${ft.bbox[3]}</ows:UpperCorner></ows:WGS84BoundingBox>` : ''}
  </FeatureType>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${href}"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues>
        ${outputFormats.map((f) => `<ows:Value>${f}</ows:Value>`).join('')}
      </ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  ${types}
</wfs:WFS_Capabilities>`;
}

function bandCaps() {
  return capsXml([{
    name: 'SERVICE_TEST:adresses',
    title: 'Données Base Adresse Nationale',
    abstract: 'BAN édition 2026-12-14',
  }], { countDefault: 7, href: 'https://data.geopf.fr/wfs' });
}

function communeCaps() {
  return capsXml([{
    name: 'SERVICE_TEST:commune_libre',
    title: 'Limites administratives mises a jour en continu - commune',
    abstract: 'Limites administratives mises a jour en continu (ADMIN EXPRESS) - commune ; édition 2026-12-15',
  }], { countDefault: 7, href: 'https://data.geopf.fr/wfs' });
}

test('étape 10 — aucun typeName ni URL de couche en dur dans les modules de flux', () => {
  const zone = readFileSync('src/layers/franceIgn/zoneFlux.js', 'utf8');
  const discovery = readFileSync('src/layers/franceIgn/zoneDiscovery.js', 'utf8');
  for (const forbidden of [
    'BAN.DATA.GOUV:ban',
    'BAN-PLUS:adresse',
    'LIMITES_ADMINISTRATIVES_EXPRESS',
    'CADASTRALPARCELS',
    'PAYIS',
    'ms:risq_zonage_sismique',
    'ms:CAVITE_LOCALISEE',
    'ms:MVT_LOCALISE',
    'ms:INSTALLATIONS_NUCLEAIRES',
    'ms:ETABLISSEMENTS_POLLUEURS',
    'ms:C_GAZ',
    'ms:C_HYDROCARBURES',
    'ms:C_PRODUITS_CHIM',
    'ms:LIMITETRI_FXX',
  ]) {
    assert.ok(!zone.includes(forbidden), `zoneFlux.js ne contient pas ${forbidden}`);
  }
  for (const forbidden of ['BAN.DATA.GOUV', 'LIMITES_ADMINISTRATIVES_EXPRESS', 'CADASTRALPARCELS', 'TYPENAMES=', 'typeName=']) {
    assert.ok(!discovery.includes(forbidden), `zoneDiscovery.js ne contient pas ${forbidden}`);
  }
  assert.doesNotMatch(zone, /communes\/[0-9]{5}\/geojson\/parcelles/, 'aucune URL de parcelles d’une commune écrite en dur');
  assert.doesNotMatch(zone, /\/csv\/\d{4}\/communes\/[0-9]{2,3}\/[0-9]{5}\.csv/, 'aucune URL de fichier DVF écrite en dur');
  assert.match(zone, /selectFeatureType/, 'les couches WFS sont choisies dans GetCapabilities');
  assert.match(zone, /GetCapabilities|parseCapabilities/, 'la découverte lit GetCapabilities');
});

test('étape 10 — BAN : typeName et pagination lus dans GetCapabilities, une page utile, cache TTL', async () => {
  resetZoneFluxCaches();
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(String(url));
    const parsed = new URL(url);
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(bandCaps());
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({
        type: 'FeatureCollection',
        numberMatched: 2,
        numberReturned: 2,
        features: [
          { type: 'Feature', id: 'a', geometry: { type: 'Point', coordinates: [-0.578, 44.832] }, properties: { id: 'a', numero: '1', nom_voie: 'Rue A', code_postal: '33000', nom_commune: 'Bordeaux' } },
          { type: 'Feature', id: 'b', geometry: { type: 'Point', coordinates: [-0.577, 44.833] }, properties: { id: 'b', numero: '2', nom_voie: 'Rue B', code_postal: '33000', nom_commune: 'Bordeaux' } },
        ],
      });
    }
    return new Response('not found', { status: 404 });
  };
  let now = 1_000_000;
  const cache = new Map();
  const base = { layerId: 'ban', bbox: [-0.58, 44.83, -0.576, 44.834], zoom: 500, fetchImpl, clock: () => now, cache };
  const first = await queryZoneFlux(base);
  assert.equal(first.typeName, 'SERVICE_TEST:adresses');
  assert.equal(first.geometryKind, 'point');
  assert.equal(first.objects, 2);
  assert.equal(first.matched, 2);
  assert.equal(first.pages, 1);
  assert.equal(first.complete, true);
  assert.equal(first.features[0].geometry, 'point');
  assert.equal(first.features[0].lat, 44.832);
  assert.match(first.features[0].title, /1 Rue A/);
  const getFeature = requests.map((u) => new URL(u)).filter((u) => u.searchParams.get('request') === 'GetFeature');
  assert.equal(getFeature.length, 1, 'une seule page utile pour la zone');
  assert.equal(getFeature[0].searchParams.get('typeNames'), 'SERVICE_TEST:adresses');
  assert.equal(getFeature[0].searchParams.get('bbox'), '-0.58,44.83,-0.576,44.834,EPSG:4326');
  assert.equal(getFeature[0].searchParams.get('count'), '7');
  assert.ok(first.bytes > 0 && first.latencyMs >= 0);
  const second = await queryZoneFlux(base);
  assert.equal(second.cached, true);
  assert.equal(requests.filter((u) => u.includes('request=GetFeature')).length, 1, 'cache court sans nouvel appel');
  now += 5 * 60 * 1000 + 1;
  const third = await queryZoneFlux(base);
  assert.equal(third.cached, false);
  assert.equal(requests.filter((u) => u.includes('request=GetFeature')).length, 2, 'le cache expire après le TTL');

  await assert.rejects(
    () => queryZoneFlux({ ...base, cache: new Map(), maxObjects: 1 }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.match(error.message, /plafond/i);
      for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
        assert.ok(field in error.details, `blocage.${field}`);
      }
      assert.deepEqual(error.details.limit, { maxObjects: 1 });
      assert.equal(error.details.matched, 2);
      return true;
    },
  );
});

test('étape 10 — Cadastre : base Etalab lue dans l’annuaire, une seule page de parcelles, repli arrondissement', async () => {
  resetZoneFluxCaches();
  const requests = [];
  const bundlerCalls = [];
  const bbox = [1, 1, 2, 2];
  const communeFeature = {
    type: 'Feature',
    id: 'commune.1',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [0, 3], [0, 0]]] },
    properties: { code_insee: '99999', nom_officiel: 'Commune test', code_insee_du_departement: '99' },
  };
  const parcelInside = {
    type: 'Feature',
    id: '99999000AB0001',
    geometry: { type: 'Polygon', coordinates: [[[1.2, 1.2], [1.8, 1.2], [1.8, 1.8], [1.2, 1.8], [1.2, 1.2]]] },
    properties: { id: '99999000AB0001', commune: '99999', section: 'AB', numero: '1', contenance: 100 },
  };
  const parcelOutside = {
    type: 'Feature',
    id: '99999000AB0002',
    geometry: { type: 'Polygon', coordinates: [[[8, 8], [9, 8], [9, 9], [8, 9], [8, 8]]] },
    properties: { id: '99999000AB0002', commune: '99999', section: 'AB', numero: '2', contenance: 200 },
  };
  const fetchImpl = async (url) => {
    const text = String(url);
    requests.push(text);
    const parsed = new URL(text);
    if (parsed.hostname === 'www.data.gouv.fr') {
      return jsonRes({ data: [{ title: 'API Cadastre', base_api_url: 'https://cadastre.exemple.test/bundler/' }] });
    }
    if (parsed.hostname === 'cadastre.exemple.test') {
      bundlerCalls.push(parsed.pathname);
      return jsonRes({ type: 'FeatureCollection', features: [parcelInside, parcelOutside] });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(communeCaps());
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [communeFeature] });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await queryZoneFlux({ layerId: 'cadastre', bbox, zoom: 500, fetchImpl, clock: () => 1000, cache: new Map() });
  assert.equal(result.geometryKind, 'polygon');
  assert.equal(result.objects, 1, 'seule la parcelle de la zone est dessinée');
  assert.equal(result.objectsRead, 2, 'les deux parcelles de la commune sont lues puis filtrées sur la bbox');
  assert.equal(result.pages, 1, 'une seule page de parcelles pour la commune');
  assert.equal(bundlerCalls.length, 1);
  assert.match(bundlerCalls[0], /\/communes\/99999\/geojson\/parcelles$/);
  const feature = result.features[0];
  assert.equal(feature.geometry, 'polygon');
  assert.ok(feature.parts.length > 0);
  assert.deepEqual(feature.parts[0][0], feature.parts[0].at(-1), 'anneau fermé');
  assert.equal(feature.vertices, feature.parts.reduce((sum, part) => sum + part.length, 0));
  assert.equal(feature.bounds[2] >= bbox[0] && feature.bounds[0] <= bbox[2], true);
  assert.ok(result.bytes < 1_000_000, 'ne lit pas les 29 Go du cadastre');
  assert.ok(requests.some((u) => u.includes('dataservices')), 'base API découverte dans l’annuaire data.gouv');
  assert.equal(result.discovery.cadastreBase.via, 'data.gouv.fr dataservices');
});

test('étape 10 — DVF : millésimes et communes découverts, fichiers ciblés, sans-coordonnée comptés', async () => {
  resetZoneFluxCaches();
  const requests = [];
  const bbox = [1, 1, 2, 2];
  const communeFeature = {
    type: 'Feature',
    id: 'commune.1',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [0, 3], [0, 0]]] },
    properties: { code_insee: '99999', nom_officiel: 'Commune test', code_insee_du_departement: '99' },
  };
  const csv = [
    'id_mutation,date_mutation,nature_mutation,valeur_fonciere,code_postal,commune,longitude,latitude,surface_reelle_bati,id_parcelle',
    'm1,2024-05-01,Vente,200000,99001,Commune test,1.5,1.5,100,p1',
    'm2,2024-06-01,Vente,150000,99001,Commune test,,,50,p2',
    'm3,2024-07-01,Vente,250000,99001,Commune test,8,8,120,p3',
  ].join('\n');
  const fetchImpl = async (url) => {
    const text = String(url);
    requests.push(text);
    const parsed = new URL(text);
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname === '/geo-dvf/latest/csv/') {
      return new Response('<a href="/geo-dvf/latest/csv/2024/">2024/</a><a href="/geo-dvf/latest/csv/2025/">2025/</a>');
    }
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname === '/geo-dvf/latest/csv/2024/communes/99/99999.csv') {
      return new Response(csv, { headers: { 'Content-Type': 'text/csv' } });
    }
    if (parsed.hostname === 'files.data.gouv.fr' && parsed.pathname === '/geo-dvf/latest/csv/2025/communes/99/99999.csv') {
      return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(communeCaps());
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [communeFeature] });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await queryZoneFlux({ layerId: 'dvf', bbox, zoom: 500, fetchImpl, clock: () => 2000, cache: new Map() });
  assert.deepEqual(result.years, [2024, 2025]);
  assert.equal(result.objects, 1, 'une seule vente localisée dans la zone');
  assert.equal(result.unplaced, 1, 'la ligne sans coordonnée est comptée, jamais posée à 0,0');
  assert.equal(result.files.length, 1);
  assert.equal(result.pages, 1, 'une page utile par millésime et par commune');
  assert.ok(result.missingYears.some((m) => m.year === 2025), 'millésime absent remonte');
  const sale = result.features[0];
  assert.equal(sale.geometry, 'point');
  assert.equal(sale.lat, 1.5);
  assert.equal(sale.lon, 1.5);
  assert.equal(sale.prixM2, 2000);
  assert.equal(sale.properties.nature_mutation, 'Vente');
  const csvRequests = requests.filter((u) => u.includes('/geo-dvf/latest/csv/2024/communes/'));
  assert.equal(csvRequests.length, 1, 'un seul fichier ciblé lu par millésime');
  assert.ok(!requests.some((u) => /csv\/2024\/communes\/\d+\/$/.test(u)), 'aucun téléchargement global');
});

function georisquesCaps() {
  const titles = [
    'Zonage sismique',
    'Cavités souterraines abandonnées d\'origine non minière',
    'Mouvements de Terrain',
    'Installations nucléaires de base (INB)',
    'Etablissements Pollueurs',
    'Canalisations de transport de matières dangereuses : Gaz naturel',
    'Canalisations de transport de matières dangereuses : Hydrocarbures',
    'Canalisations de transport de matières dangereuses : Produits chimiques',
    'Périmètre de TRI - France métropolitaine - Rapportage 2020',
  ];
  return capsXml(titles.map((title, i) => ({
    name: `SERVICE_TEST:danger_${i + 1}`,
    title,
    bbox: i === 8 ? [38, -5, 52, 10] : null,
  })), {
    countDefault: 2,
    outputFormats: ['application/gml+xml; version=3.2'],
    href: 'https://www.georisques.gouv.fr/services',
  });
}

test('étape 10 — Géorisques : 9 familles découvertes par titre, pagination complète, bbox lat/lon', async () => {
  resetZoneFluxCaches();
  const requests = [];
  const bbox = [2.30, 48.84, 2.36, 48.87];
  const fetchImpl = async (url) => {
    const text = String(url);
    requests.push(text);
    const parsed = new URL(text);
    const action = parsed.searchParams.get('REQUEST') || parsed.searchParams.get('request');
    if (action === 'GetCapabilities') return xmlRes(georisquesCaps());
    if (action === 'GetFeature') {
      const type = parsed.searchParams.get('TYPENAMES') || parsed.searchParams.get('typeNames');
      const start = Number(parsed.searchParams.get('STARTINDEX') || parsed.searchParams.get('startIndex') || 0);
      if (type === 'SERVICE_TEST:danger_1') {
        const pages = new Map([
          [0, [{ type: 'Feature', id: 's1', geometry: { type: 'Polygon', coordinates: [[[2.31, 48.85], [2.32, 48.85], [2.32, 48.86], [2.31, 48.86], [2.31, 48.85]]] }, properties: { gid: 's1', zone_sismicite: '1 - TRES FAIBLE' } }, { type: 'Feature', id: 's2', geometry: { type: 'Polygon', coordinates: [[[2.32, 48.85], [2.33, 48.85], [2.33, 48.86], [2.32, 48.86], [2.32, 48.85]]] }, properties: { gid: 's2', zone_sismicite: '1 - TRES FAIBLE' } }]],
          [2, [{ type: 'Feature', id: 's3', geometry: { type: 'Polygon', coordinates: [[[2.33, 48.85], [2.34, 48.85], [2.34, 48.86], [2.33, 48.86], [2.33, 48.85]]] }, properties: { gid: 's3', zone_sismicite: '1 - TRES FAIBLE' } }]],
        ]);
        const rows = pages.get(start) || [];
        return jsonRes({ type: 'FeatureCollection', features: rows });
      }
      if (type === 'SERVICE_TEST:danger_5') {
        return jsonRes({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', id: 'p1', geometry: { type: 'Point', coordinates: [2.35, 48.86] }, properties: { identifiant: 'p1', nom: 'Établissement test' } }],
        });
      }
      return new Response('', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  const cache = new Map();
  const result = await queryZoneFlux({ layerId: 'georisques', bbox, zoom: 500, fetchImpl, clock: () => 3000, cache });
  assert.equal(result.layers.length, 9, '9 familles de dangers découvertes');
  assert.equal(result.geometryKind, 'mixed');
  assert.equal(result.objects, 4);
  assert.equal(result.objectsRead, 4);
  assert.equal(result.complete, true);
  const sismique = result.layers.find((l) => l.key === 'sismique');
  assert.equal(sismique.objects, 3);
  assert.equal(sismique.pages, 2, 'les deux pages de la famille sismique sont lues');
  assert.ok(result.layers.filter((l) => l.key !== 'sismique').every((l) => l.pages === 1));
  assert.ok(result.features.some((f) => f.geometry === 'point'), 'les établissements pollueurs restent des points');
  assert.ok(result.features.some((f) => f.geometry === 'polygon'), 'les zonages restent des polygones complets');
  for (const feature of result.features) {
    if (feature.geometry === 'polygon') {
      assert.ok(feature.parts.length > 0);
      assert.equal(feature.vertices, feature.parts.reduce((sum, part) => sum + part.length, 0));
      for (const part of feature.parts) assert.deepEqual(part[0], part.at(-1));
    }
  }
  const getFeatures = requests.map((u) => new URL(u)).filter((u) => (u.searchParams.get('REQUEST') || u.searchParams.get('request')) === 'GetFeature');
  assert.equal(getFeatures.length, 10, '2 pages sismique + 8 familles sur une page');
  for (const request of getFeatures) {
    assert.equal(request.searchParams.get('BBOX'), '48.84,2.3,48.87,2.36,EPSG:4326', 'bbox Géorisques en lat,lon');
    assert.equal(request.searchParams.get('OUTPUTFORMAT'), 'application/json; subtype=geojson; charset=utf-8');
    assert.equal(request.searchParams.get('SRSNAME'), 'urn:ogc:def:crs:EPSG::4326');
    assert.match(request.searchParams.get('TYPENAMES'), /^SERVICE_TEST:danger_/);
  }
  const cached = await queryZoneFlux({ layerId: 'georisques', bbox, zoom: 500, fetchImpl, clock: () => 3001, cache });
  assert.equal(cached.cached, true);
  assert.equal(requests.filter((u) => /[?&](REQUEST|request)=GetFeature/.test(u)).length, 10);
});

test('étape 10 — route /api/atlas/zone-flux : succès, cache, repli local et blocage chiffré', async () => {
  resetZoneFluxCaches();
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(bandCaps());
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({
        type: 'FeatureCollection',
        numberMatched: 2,
        features: [
          { type: 'Feature', id: 'a', geometry: { type: 'Point', coordinates: [-0.578, 44.832] }, properties: { id: 'a', numero: '1', nom_voie: 'Rue A', nom_commune: 'Bordeaux' } },
          { type: 'Feature', id: 'b', geometry: { type: 'Point', coordinates: [-0.577, 44.833] }, properties: { id: 'b', numero: '2', nom_voie: 'Rue B', nom_commune: 'Bordeaux' } },
        ],
      });
    }
    return new Response('', { status: 404 });
  };
  const cache = new Map();
  const request = new Request('https://atlas.local/api/atlas/zone-flux?layer=ban&bbox=-0.58,44.83,-0.576,44.834&zoom=500');
  const first = await zoneFluxRoute(request, {}, { fetchImpl, clock: () => 1234, cache });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'public, max-age=60');
  assert.equal(first.headers.get('x-zone-flux-cache'), 'miss');
  const body = await first.json();
  assert.equal(body.objects, 2);
  assert.equal(body.pages, 1);
  assert.equal(body.layer, 'ban');
  const second = await zoneFluxRoute(request, {}, { fetchImpl, clock: () => 1235, cache });
  assert.equal(second.headers.get('x-zone-flux-cache'), 'hit');

  const assetFetch = async (req) => {
    if (new URL(req.url).pathname === '/data/layers/fr-ban-adresses.json') {
      return jsonRes({
        id: 'fr-ban-adresses',
        points: [
          { lat: 44.832, lon: -0.578, count: 4, title: '4 adresses' },
          { lat: 10, lon: 10, count: 1, title: 'hors zone' },
        ],
      });
    }
    return new Response('', { status: 404 });
  };
  const failingFetch = async () => { throw new Error('BAN coupée'); };
  const fallbackResponse = await zoneFluxRoute(
    new Request('https://atlas.local/api/atlas/zone-flux?layer=ban&bbox=-0.58,44.83,-0.576,44.834&zoom=500'),
    { ASSETS: { fetch: assetFetch } },
    { fetchImpl: failingFetch, clock: () => 5000 },
  );
  assert.equal(fallbackResponse.status, 200);
  assert.equal(fallbackResponse.headers.get('cache-control'), 'no-store');
  const fallback = await fallbackResponse.json();
  assert.equal(fallback.ok, true);
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.fallbackLayer, 'fr-ban-adresses');
  assert.equal(fallback.features.length, 1, 'seul le point local de la zone est repris');
  assert.equal(fallback.features[0].geometry, 'point');
  for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
    assert.ok(field in fallback.blocked, `repli.blocked.${field}`);
  }
  assert.match(fallback.blocked.response, /BAN coupée/);
  assert.equal(fallback.blocked.latencyMs >= 0, true);

  const unknown = await zoneFluxRoute(new Request('https://atlas.local/api/atlas/zone-flux?layer=inconnue&bbox=0,0,1,1'));
  assert.equal(unknown.status, 400);
  const invalid = await zoneFluxRoute(new Request('https://atlas.local/api/atlas/zone-flux?layer=ban&bbox=ouest'));
  assert.equal(invalid.status, 400);
});

function discoveryMock({ hits = 5 } = {}) {
  const requests = [];
  const wfsCaps = capsXml([
    { name: 'SERVICE_TEST:zone', title: 'Couche de test', bbox: [1, 1, 3, 3] },
    { name: 'SERVICE_TEST:hors_zone', title: 'Couche hors zone', bbox: [10, 10, 12, 12] },
  ], { href: 'https://exemple.test/wfs' });
  const directory = {
    result: {
      count: hits,
      results: [
        {
          id: 'ds1',
          title: { fr: 'Service WFS de test' },
          country: { id: 'fr', label: 'France' },
          distributions: [{ title: { fr: 'OGC:WFS' }, access_url: ['https://exemple.test/wfs'] }],
        },
        {
          id: 'ds2',
          title: { fr: 'Service OGC API de test' },
          country: { id: 'fr', label: 'France' },
          distributions: [{ title: { fr: 'OGC API Features' }, access_url: ['https://exemple.test/ogcapi/'] }],
        },
      ],
    },
  };
  const fetchImpl = async (url) => {
    const text = String(url);
    requests.push(text);
    const parsed = new URL(text);
    if (parsed.hostname === 'data.europa.eu') {
      if (parsed.searchParams.get('q') === 'France' && !parsed.searchParams.has('facets')) {
        return jsonRes({ result: { count: 2, results: [{ country: { id: 'fr', label: 'France' } }] } });
      }
      return jsonRes(directory);
    }
    if (parsed.hostname === 'exemple.test' && parsed.pathname === '/wfs') {
      if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(wfsCaps);
      return new Response('not found', { status: 404 });
    }
    if (parsed.hostname === 'exemple.test' && parsed.pathname === '/ogcapi/') {
      if (parsed.searchParams.has('service')) return new Response('not found', { status: 404 });
      return jsonRes({ links: [{ rel: 'data', href: 'https://exemple.test/ogcapi/collections' }] });
    }
    if (parsed.hostname === 'exemple.test' && parsed.pathname === '/ogcapi/collections') {
      return jsonRes({
        collections: [
          { id: 'zone', title: 'Zone test', extent: { spatial: { bbox: [[1, 1, 3, 3]] } } },
          { id: 'hors', title: 'Hors zone', extent: { spatial: { bbox: [[10, 10, 12, 12]] } } },
        ],
      });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, requests };
}

test('étape 10 — découverte générique : annuaire par pays, WFS et OGC API sondés pour la bbox, plafonds chiffrés', async () => {
  resetZoneDiscoveryCaches();
  const { fetchImpl, requests } = discoveryMock({ hits: 5 });
  const cache = new Map();
  const bbox = [1.5, 1.5, 2.5, 2.5];
  const result = await discoverZoneSources({
    country: 'France',
    bbox,
    queries: ['WFS'],
    fetchImpl,
    clock: () => 1000,
    cache,
    limit: 2,
    maxProbes: 4,
    timeoutMs: 1000,
  });
  assert.equal(result.country.id, 'fr');
  assert.equal(result.country.resolvedFrom, 'annuaire');
  const facetUrl = requests.map((u) => new URL(u)).find((u) => u.hostname === 'data.europa.eu' && u.searchParams.has('facets'));
  assert.ok(facetUrl);
  assert.deepEqual(JSON.parse(facetUrl.searchParams.get('facets')), { country: ['fr'] });
  assert.equal(facetUrl.searchParams.get('filters'), 'dataset');
  assert.equal(result.directory.examined, 2);
  assert.equal(result.directory.hits, 5);
  const wfs = result.sources.find((s) => s.protocol === 'WFS');
  assert.ok(wfs, 'source WFS découverte');
  assert.equal(wfs.layers.length, 1, 'seule la couche qui intersecte la bbox est retenue');
  assert.equal(wfs.layers[0].id, 'SERVICE_TEST:zone', 'typeName lu dans GetCapabilities');
  assert.equal(wfs.layers[0].title, 'Couche de test');
  const ogc = result.sources.find((s) => s.protocol === 'OGC API Features');
  assert.ok(ogc, 'source OGC API découverte');
  assert.equal(ogc.layers.length, 1);
  assert.equal(ogc.layers[0].id, 'zone');
  assert.match(ogc.layers[0].itemsUrl, /\/collections\/zone\/items$/);
  assert.ok(result.blocked.some((b) => /Plafond d’annuaire/.test(b.reason)), 'limite d’annuaire chiffrée');
  const block = result.blocked.find((b) => /Plafond d’annuaire/.test(b.reason));
  assert.equal(block.matched, 5);
  assert.equal(block.objectsRead, 2);
  assert.deepEqual(block.limit, { maxDirectoryResults: 2 });
  assert.equal(result.complete, false);

  const again = await discoverZoneSources({ country: 'France', bbox, queries: ['WFS'], fetchImpl, clock: () => 1001, cache, limit: 2, maxProbes: 4 });
  assert.equal(again.cached, true);
  assert.equal(requests.filter((u) => u.includes('/wfs?')).length, 1, 'cache court : pas de nouvelle sonde');

  const limited = await discoverZoneSources({
    country: 'fr',
    bbox,
    queries: ['WFS'],
    fetchImpl,
    clock: () => 1002,
    cache: new Map(),
    limit: 2,
    maxProbes: 1,
    timeoutMs: 1000,
  });
  assert.equal(limited.probed, 1);
  assert.ok(limited.blocked.some((b) => /Plafond technique de sondes/.test(b.reason)));
  const probeBlock = limited.blocked.find((b) => /Plafond technique de sondes/.test(b.reason));
  assert.equal(probeBlock.limit.maxProbes, 1);
  assert.equal(probeBlock.matched, 2);
});

test('étape 10 — route /api/atlas/zone-sources : pays, bbox et réponse chiffrée', async () => {
  resetZoneDiscoveryCaches();
  const { fetchImpl } = discoveryMock({ hits: 2 });
  const request = new Request('https://atlas.local/api/atlas/zone-sources?country=fr&bbox=1.5,1.5,2.5,2.5&limit=2&maxProbes=4&q=WFS');
  const response = await zoneSourcesRoute(request, {}, { fetchImpl, clock: () => 1000, cache: new Map(), timeoutMs: 1000 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.country.id, 'fr');
  assert.ok(body.sources.length >= 2);
  assert.equal(body.counts.sources, body.sources.length);
  const invalidCountry = await zoneSourcesRoute(new Request('https://atlas.local/api/atlas/zone-sources?bbox=1.5,1.5,2.5,2.5'));
  assert.equal(invalidCountry.status, 400);
  const invalidBbox = await zoneSourcesRoute(new Request('https://atlas.local/api/atlas/zone-sources?country=fr&bbox=bad'));
  assert.equal(invalidBbox.status, 400);
});

test('étape 10 — front : le module zone-flux expose les 4 couches et demande la bbox visible', async () => {
  const code = readFileSync('public/atlas/zone-flux.js', 'utf8');
  let requested = null;
  const payload = {
    ok: true,
    geometryKind: 'mixed',
    objects: 2,
    pages: 9,
    bytes: 1234,
    latencyMs: 42,
    fetchedAt: '2026-12-16T10:00:00.000Z',
    source: { name: 'Géorisques WFS', endpoint: 'https://www.georisques.gouv.fr/services', license: 'Licence Ouverte 2.0' },
    features: [{ id: 'a', geometry: 'point', lat: 48.85, lon: 2.35, title: 'Point' }, { id: 'b', geometry: 'polygon', parts: [[[2.3, 48.8], [2.4, 48.8], [2.4, 48.9], [2.3, 48.8]]], title: 'Zone' }],
  };
  const sandbox = {
    window: {},
    URLSearchParams,
    fetch: async (url) => {
      requested = String(url);
      return { ok: true, status: 200, json: async () => payload };
    },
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
  sandbox.window = sandbox;
  new Script(code).runInNewContext(sandbox);
  const flux = sandbox.window.ATLAS_ZONE_FLUX;
  assert.ok(flux);
  const catalog = flux.catalog();
  assert.equal(catalog.length, 7);
  assert.deepEqual(catalog.map((entry) => entry.id), [
    'fr-ban-adresses',
    'fr-cadastre-parcels',
    'fr-dvf-sales',
    'fr-georisques-risks',
    'fr-entreprises',
    'fr-population-communes',
    'fr-permis-construire',
  ]);
  assert.equal(flux.has('fr-ban-adresses'), true);
  assert.equal(flux.layer('fr-ban-adresses').fallback, 'fr-ban-adresses');
  assert.equal(flux.layer('fr-cadastre-parcels').fallback, 'fr-cadastre-parcels');
  assert.equal(flux.layer('fr-dvf-sales').fallback, 'fr-dvf-sales');
  assert.equal(flux.layer('fr-georisques-risks').fallback, 'fr-georisques-risks');
  assert.equal(flux.use('fr-ban-adresses', { zoom: 10 }), false);
  assert.equal(flux.use('fr-ban-adresses', { zoom: 500 }), true);
  const cam = { lat: 48.85, lon: 2.35, zoom: 500, lens: 'Carte', CX: 500, CY: 400, W: 1000, H: 800 };
  const bbox = flux.viewBBox(cam);
  assert.equal(bbox.length, 4);
  assert.ok(bbox.every(Number.isFinite));
  assert.ok(bbox[0] < bbox[2] && bbox[1] < bbox[3]);
  assert.match(flux.viewKey('fr-ban-adresses', cam), /^fr-ban-adresses\|/);
  const snapshot = await flux.read('fr-georisques-risks', cam, { bbox: [2.30, 48.84, 2.36, 48.87] });
  assert.equal(requested.includes('/api/atlas/zone-flux?layer=georisques'), true);
  assert.equal(requested.includes('bbox=2.30000,48.84000,2.36000,48.87000'), true);
  assert.equal(snapshot.kind, 'mixed');
  assert.equal(snapshot.records.length, 2);
  assert.equal(snapshot.count, 2);
  assert.match(flux.statusText({ count: 2, fluxMeta: payload }), /9 page\(s\)/);
  assert.ok(readFileSync('public/atlas/live-layers.js', 'utf8').includes('ATLAS_ZONE_FLUX'), 'live-layers branche le flux par zone');
  assert.ok(readFileSync('public/atlas/live-layers.js', 'utf8').includes("entry.kind === 'mixed'"), 'live-layers dessine les points et polygones mêlés');
  assert.ok(readFileSync('index.html', 'utf8').includes('/atlas/zone-flux.js'), 'index charge le module');
});

function seededRandom(seedText) {
  let seed = [...seedText].reduce((sum, char) => sum + char.charCodeAt(0), 0) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function assertPolygonRecord(record, layer, bbox) {
  assert.ok(record && record.id && record.title, `${layer} : objet complet`);
  assert.equal(record.geometry, 'polygon', `${layer} : polygone`);
  assert.ok(Array.isArray(record.parts) && record.parts.length > 0, `${layer} : anneaux présents`);
  let vertices = 0;
  for (const part of record.parts) {
    assert.ok(Array.isArray(part) && part.length >= 4, `${layer} : anneau complet`);
    assert.deepEqual(part[0], part.at(-1), `${layer} : anneau fermé`);
    for (const point of part) {
      assert.ok(Array.isArray(point) && point.length >= 2);
      const [lon, lat] = point;
      assert.ok(Number.isFinite(lon) && Math.abs(lon) <= 180, `${layer} : longitude`);
      assert.ok(Number.isFinite(lat) && Math.abs(lat) <= 90, `${layer} : latitude`);
      assert.ok(lon >= record.bounds[0] - 1e-6 && lon <= record.bounds[2] + 1e-6, `${layer} : borne lon`);
      assert.ok(lat >= record.bounds[1] - 1e-6 && lat <= record.bounds[3] + 1e-6, `${layer} : borne lat`);
    }
    vertices += part.length;
  }
  assert.equal(vertices, record.vertices, `${layer} : tous les sommets comptés`);
  assert.ok(
    record.bounds[2] >= bbox[0] && record.bounds[0] <= bbox[2]
    && record.bounds[3] >= bbox[1] && record.bounds[1] <= bbox[3],
    `${layer} : objet intersectant la zone`,
  );
}

test('étape 10 — flux réel : nbval 100/100 sur chacune des 4 couches et une page utile par couche', { timeout: 300000 }, async () => {
  resetZoneFluxCaches();
  const seeds = {};
  // BAN : 474 adresses de Bordeaux, une page WFS.
  const banBbox = [-0.58, 44.83, -0.576, 44.834];
  const ban = await queryZoneFlux({ layerId: 'ban', bbox: banBbox, zoom: 500 });
  assert.ok(ban.objects > 0 && ban.objects <= 500, 'BAN : objets de la zone');
  assert.equal(ban.complete, true);
  assert.equal(ban.pages, 1, 'BAN : une seule page utile');
  assert.ok(typeof ban.typeName === 'string' && ban.typeName.includes(':'), 'BAN : typeName découvert dans GetCapabilities');
  assert.equal(ban.matched, ban.objects, 'BAN : tous les objets annoncés sont lus');
  assert.ok(ban.bytes < 10_000_000, 'BAN : ne télécharge pas les 91 Mo du repli');
  seeds.ban = 0;
  const banRandom = seededRandom('ban');
  for (let i = 0; i < 100; i += 1) {
    const record = ban.features[Math.floor(banRandom() * ban.features.length)];
    assert.ok(record && record.id && record.title, 'BAN : objet complet');
    assert.equal(record.geometry, 'point');
    assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'BAN : latitude');
    assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'BAN : longitude');
    assert.ok(Math.abs(record.lat) > 0.0001 || Math.abs(record.lon) > 0.0001, 'BAN : jamais 0,0');
    assert.ok(record.lon >= banBbox[0] - 1e-6 && record.lon <= banBbox[2] + 1e-6, 'BAN : lon dans la zone');
    assert.ok(record.lat >= banBbox[1] - 1e-6 && record.lat <= banBbox[3] + 1e-6, 'BAN : lat dans la zone');
    assert.ok(record.properties && typeof record.properties.code_insee === 'string', 'BAN : attributs conservés');
    seeds.ban += 1;
  }
  assert.equal(seeds.ban, 100);

  // Cadastre : 457 parcelles de Paris 1er/3e/4e, puis preuve d'une page sur une zone mono-arrondissement.
  const cadBbox = [2.345, 48.855, 2.355, 48.86];
  const cad = await queryZoneFlux({ layerId: 'cadastre', bbox: cadBbox, zoom: 500 });
  assert.ok(cad.objects > 100, 'Cadastre : parcelles de la zone');
  assert.equal(cad.complete, true);
  assert.equal(cad.geometryKind, 'polygon');
  assert.ok(cad.bytes < 20_000_000, 'Cadastre : ne lit pas les 29 Go');
  seeds.cadastre = 0;
  const cadRandom = seededRandom('cadastre');
  for (let i = 0; i < 100; i += 1) {
    assertPolygonRecord(cad.features[Math.floor(cadRandom() * cad.features.length)], 'cadastre', cadBbox);
    seeds.cadastre += 1;
  }
  assert.equal(seeds.cadastre, 100);
  const onePageCad = await queryZoneFlux({
    layerId: 'cadastre',
    bbox: [2.336, 48.859, 2.34, 48.861],
    zoom: 500,
    cache: new Map(),
  });
  assert.ok(onePageCad.objects > 0, 'Cadastre : parcelles présentes sur la zone mono-arrondissement');
  assert.equal(onePageCad.pages, 1, 'Cadastre : une seule page utile');
  assert.equal(onePageCad.requests.filter((r) => r.url.includes('/geojson/parcelles') && !r.missing).length, 1, 'Cadastre : une seule page de parcelles lue');
  assert.ok(onePageCad.bytes < 2_000_000, 'Cadastre : une page ciblée, pas le département');

  // DVF : 139 ventes de Paris, un fichier ciblé par millésime et par commune.
  const dvfBbox = [2.336, 48.858, 2.342, 48.862];
  const dvf = await queryZoneFlux({ layerId: 'dvf', bbox: dvfBbox, zoom: 500 });
  assert.ok(dvf.objects > 0, 'DVF : ventes de la zone');
  assert.equal(dvf.complete, true);
  assert.equal(dvf.geometryKind, 'point');
  // Zone communale (< 0,05 deg²) : 3 millésimes récents pour rester sous la limite Worker.
  assert.ok(Array.isArray(dvf.years) && dvf.years.length >= 3, 'DVF : millésimes découverts');
  assert.ok(dvf.pages === dvf.files.length, 'DVF : une page utile par fichier ciblé');
  assert.ok(dvf.files.length <= dvf.years.length * dvf.targets.length, 'DVF : un seul fichier par millésime et par commune');
  assert.ok(dvf.bytes < 10_000_000, 'DVF : ne lit pas le jeu global');
  assert.ok(dvf.unplaced >= 0 && Number.isInteger(dvf.unplaced), 'DVF : lignes sans coordonnée comptées');
  seeds.dvf = 0;
  const dvfRandom = seededRandom('dvf');
  for (let i = 0; i < 100; i += 1) {
    const record = dvf.features[Math.floor(dvfRandom() * dvf.features.length)];
    assert.ok(record && record.id && record.title, 'DVF : objet complet');
    assert.equal(record.geometry, 'point');
    assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'DVF : latitude');
    assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'DVF : longitude');
    assert.ok(Math.abs(record.lat) > 0.0001 || Math.abs(record.lon) > 0.0001, 'DVF : jamais 0,0');
    assert.ok(record.lon >= dvfBbox[0] - 1e-6 && record.lon <= dvfBbox[2] + 1e-6, 'DVF : lon dans la zone');
    assert.ok(record.lat >= dvfBbox[1] - 1e-6 && record.lat <= dvfBbox[3] + 1e-6, 'DVF : lat dans la zone');
    assert.ok(record.properties && typeof record.properties.id_mutation === 'string', 'DVF : attributs conservés');
    assert.ok(Number.isInteger(record.annee), 'DVF : millésime porté');
    seeds.dvf += 1;
  }
  assert.equal(seeds.dvf, 100);

  // Géorisques : 9 familles, une page par famille sur Paris, points et polygones complets.
  const geoBbox = [2.30, 48.84, 2.36, 48.87];
  const geo = await queryZoneFlux({ layerId: 'georisques', bbox: geoBbox, zoom: 500 });
  assert.ok(geo.objects > 0, 'Géorisques : dangers de la zone');
  assert.equal(geo.complete, true);
  assert.equal(geo.geometryKind, 'mixed');
  assert.equal(geo.layers.length, 9, 'Géorisques : 9 familles de dangers');
  assert.ok(geo.layers.every((l) => l.pages === 1), 'Géorisques : une seule page par famille');
  assert.equal(geo.pages, 9);
  assert.equal(geo.layers.reduce((sum, l) => sum + l.objects, 0), geo.objects, 'Géorisques : tous les objets des familles sont comptés');
  assert.ok(geo.bytes < 2_000_000, 'Géorisques : ne télécharge pas le jeu entier');
  seeds.georisques = 0;
  const geoRandom = seededRandom('georisques');
  for (let i = 0; i < 100; i += 1) {
    const record = geo.features[Math.floor(geoRandom() * geo.features.length)];
    assert.ok(record && record.id && record.title, 'Géorisques : objet complet');
    if (record.geometry === 'point') {
      assert.ok(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90, 'Géorisques : latitude point');
      assert.ok(Number.isFinite(record.lon) && Math.abs(record.lon) <= 180, 'Géorisques : longitude point');
      assert.ok(record.lon >= geoBbox[0] - 1e-6 && record.lon <= geoBbox[2] + 1e-6, 'Géorisques : point dans la zone');
      assert.ok(record.lat >= geoBbox[1] - 1e-6 && record.lat <= geoBbox[3] + 1e-6, 'Géorisques : point dans la zone');
    } else {
      assertPolygonRecord(record, 'georisques', geoBbox);
    }
    assert.ok(typeof record.properties.risk === 'string' && record.properties.risk.length > 0, 'Géorisques : famille de danger portée');
    seeds.georisques += 1;
  }
  assert.equal(seeds.georisques, 100);
  assert.deepEqual(seeds, { ban: 100, cadastre: 100, dvf: 100, georisques: 100 });
});

test('étape 10 — découverte générique réelle : sources WFS interrogeables pour la France et la bbox métropole', { timeout: 240000 }, async () => {
  resetZoneDiscoveryCaches();
  const result = await discoverZoneSources({
    country: 'fr',
    bbox: [-5, 41, 10, 52],
    queries: ['WFS'],
    limit: 30,
    maxProbes: 8,
    timeoutMs: 12000,
    maxProbeBytes: 8 * 1024 * 1024,
  });
  assert.equal(result.ok, true);
  assert.equal(result.country.id, 'fr');
  assert.ok(result.directory.examined > 0, 'annuaire interrogé');
  assert.ok(result.probed > 0, 'services sondés');
  assert.ok(result.sources.length >= 1, 'au moins une source interrogeable découverte');
  for (const source of result.sources) {
    assert.equal(source.queryable, true);
    assert.ok(['WFS', 'OGC API Features'].includes(source.protocol));
    assert.ok(source.layers.length > 0);
    for (const layer of source.layers) {
      assert.ok(typeof layer.id === 'string' && layer.id.length > 0, 'typeName découvert');
      assert.ok(typeof layer.title === 'string' && layer.title.length > 0);
      assert.equal(layer.intersectsBbox, true);
    }
  }
  assert.ok(result.blocked.some((b) => /Plafond d’annuaire/.test(b.reason)), 'limite d’annuaire chiffrée');
  assert.ok(result.blocked.every((b) => 'bytes' in b && 'latencyMs' in b && 'pages' in b), 'blocages chiffrés');
});

test('étape 53 — BAN : curseur par tranches successives sans plafond interne d’objets', async () => {
  resetZoneFluxCaches();
  const total = 12;
  const features = Array.from({ length: total }, (_, i) => ({
    type: 'Feature',
    id: `ban.${i}`,
    geometry: { type: 'Point', coordinates: [2.3 + i / 1000, 48.85] },
    properties: { id: `75056_${i}`, numero: String(i + 1), nom_voie: `Rue ${i + 1}`, code_postal: '75001', nom_commune: 'Paris' },
  }));
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(bandCaps());
    if (parsed.searchParams.get('request') === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 7);
      const slice = features.slice(start, start + count);
      return jsonRes({ type: 'FeatureCollection', numberMatched: total, numberReturned: slice.length, features: slice });
    }
    return new Response('not found', { status: 404 });
  };
  const bbox = [2.3, 48.84, 2.4, 48.9];
  const first = await queryZoneFlux({ layerId: 'ban', bbox, zoom: 500, fetchImpl, clock: () => 1000, cache: new Map(), startIndex: 0, slicePages: 1 });
  assert.equal(first.chunked, true);
  assert.equal(first.complete, false);
  assert.equal(first.done, false);
  assert.equal(first.objectsRead, 7);
  assert.equal(first.matched, 12);
  assert.equal(first.nextStartIndex, 7);
  const second = await queryZoneFlux({ layerId: 'ban', bbox, zoom: 500, fetchImpl, clock: () => 1000, cache: new Map(), startIndex: 7, slicePages: 1 });
  assert.equal(second.complete, true);
  assert.equal(second.done, true);
  assert.equal(second.objectsRead, 5);
  assert.equal(second.nextStartIndex, null);
  const direct = await queryBanIndex({ bbox, fetchImpl, clock: () => 1000, startIndex: 7, slicePages: 1 });
  assert.equal(direct.chunked, true);
  assert.equal(direct.objectsRead, 5);
  assert.equal(direct.done, true);
  assert.deepEqual(first.features.concat(second.features).map((f) => f.id), features.map((f) => f.id));
});

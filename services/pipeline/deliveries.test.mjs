import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deliveriesGeometry, deliveriesResolved, deliveriesView, discoverDeliveries, geometryPoints, zoneGeometry, zonePlace, zonePoint } from './deliveries.mjs';

function ringAround(lon, lat, radius, count) {
  const ring = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    ring.push([Number((lon + Math.cos(angle) * radius).toFixed(6)), Number((lat + Math.sin(angle) * radius).toFixed(6))]);
  }
  ring.push(ring[0]);
  return ring;
}

function sample(dir, overrides = {}) {
  const item = {
    schema: 'atlas-delivery/1',
    id: 'demo-pharmacies-it-18-20261216',
    theme: 'sante',
    zone: { country: 'IT', region: '18', label: 'Calabria' },
    value: 772,
    unit: 'pharmacies',
    measuredAt: '2026-12-16T15:06:34.863Z',
    writtenAt: '2026-12-26T12:00:00.000Z',
    source: { name: 'Idle City', dataset: 'Ministero della Salute · ISTAT', licence: 'IODL 2.0' },
    bureau: { id: 'analyses', label: 'Bureau des analyses et des cartes' },
    agent: { id: 'hubu', name: 'Hubu', role: 'Données' },
    task: { id: 4, titre: 'Produire les données de la ville pour ATLAS.' },
    ...overrides,
  };
  fs.writeFileSync(path.join(dir, item.id + '.json'), JSON.stringify(item));
  return item;
}

test('livraisons · une couche unique, géocodée, avec source, fraîcheur et agent producteur', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  try {
    sample(dir);
    sample(dir, { id: 'demo-robots-it-20261226', theme: 'ville', zone: { country: 'IT', scope: 'ville', label: 'Idle City' }, value: 1, unit: 'robots', measuredAt: '2026-12-26T12:00:00.000Z', writtenAt: '2026-12-26T12:01:00.000Z', source: { name: 'Idle City', dataset: 'ville_edict_robots' }, bureau: { id: 'bases', label: 'Bureau des bases' }, agent: { id: 'gongbu', name: 'Gongbu' } });
    fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify({ schema: 'atlas-delivery/1', id: 'bad' }));
    const scan = discoverDeliveries({ dirs: [dir] });
    assert.equal(scan.files, 3);
    assert.equal(scan.deliveries.length, 2);
    assert.equal(scan.errors.length, 1);
    const view = deliveriesView({ dirs: [dir] });
    assert.equal(view.layer.id, 'deliveries');
    assert.equal(view.layer.count, 2);
    assert.equal(view.catalog.count, 2);
    assert.equal(view.catalog.agent, undefined);
    assert.match(view.catalog.source, /Idle City/);
    assert.match(view.catalog.producer, /Hubu/);
    assert.match(view.catalog.description, /Gongbu/);
    assert.equal(view.catalog.measuredAt, '2026-12-26T12:00:00.000Z');
    assert.equal(view.layer.readAt, view.catalog.readAt);
    const point = view.layer.points.find((p) => p.id === 'demo-pharmacies-it-18-20261216');
    assert.equal(point.value, 772);
    assert.equal(point.unit, 'pharmacies');
    assert.equal(point.zoneLabel, 'Calabria');
    assert.equal(point.producer, 'Hubu');
    assert.equal(point.source, 'Idle City');
    assert.equal(point.positionBasis, 'country-centre');
    assert.match(point.position, /position dérivée : centre du pays/);
    assert.ok(Number.isFinite(point.lat) && Number.isFinite(point.lon));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('livraisons · une zone non géocodable n’invente pas de point', () => {
  assert.equal(zonePoint({ region: '18' }), null);
  assert.equal(zonePoint({ country: 'ZZ' }), null);
  assert.deepEqual(zonePoint({ lat: 38.9, lon: 16.6 }), { lat: 38.9, lon: 16.6, basis: 'zone-point' });
  assert.equal(zonePlace({ country: 'IT', region: '18', label: 'Calabria' }), 'Calabria');
  assert.equal(zonePlace({ country: 'IT', scope: 'ville', label: 'Idle City' }), null);
  assert.equal(zonePlace({ country: 'IT', lat: 38.9, lon: 16.6, label: 'Calabria' }), null);
});

test('livraisons · une zone nommée est géocodée (Nominatim) avec son contour de région', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  const seen = [];
  try {
    sample(dir);
    sample(dir, { id: 'demo-robots-it-20261226', theme: 'ville', zone: { country: 'IT', scope: 'ville', label: 'Idle City' }, value: 1, unit: 'robots', measuredAt: '2026-12-26T12:00:00.000Z', writtenAt: '2026-12-26T12:01:00.000Z', source: { name: 'Idle City', dataset: 'ville_edict_robots' }, bureau: { id: 'bases', label: 'Bureau des bases' }, agent: { id: 'gongbu', name: 'Gongbu' } });
    const ring = [[16.0, 38.0], [17.0, 38.0], [17.0, 39.0], [16.0, 39.0], [16.0, 38.0]];
    const geocoder = async (args) => {
      seen.push({ query: args.query, country: args.country, polygon: args.polygon });
      return [{
        lat: 39.0566, lon: 16.525, name: 'Calabria', label: 'Calabria, Italia', countryCode: 'IT',
        type: 'state', addresstype: 'state', importance: 0.8, placeRank: 10,
        geometry: { type: 'Polygon', coordinates: [ring] },
      }];
    };
    const view = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile: null, delayMs: 0 });
    assert.deepEqual(seen.map((s) => [s.query, s.country, s.polygon]), [['Calabria', 'IT', true]]);
    const point = view.layer.points.find((p) => p.id === 'demo-pharmacies-it-18-20261216');
    assert.equal(point.positionBasis, 'place-geocoded');
    assert.equal(point.lat, 39.0566);
    assert.equal(point.lon, 16.525);
    assert.equal(point.zoneLabel, 'Calabria');
    assert.match(point.position, /position géocodée : Nominatim \(OpenStreetMap\)/);
    assert.match(point.position, /Calabria/);
    assert.match(point.positionSource, /Nominatim/);
    // La région est aussi publiée comme forme légère, la géométrie entière vient de la route dédiée.
    assert.equal(view.layer.features.length, 2, 'une fiche légère par livraison, même sans contour');
    const geoFeature = view.layer.features.find((f) => f.id === 'demo-pharmacies-it-18-20261216');
    assert.ok(geoFeature);
    assert.equal(geoFeature.noContour, false);
    assert.equal(geoFeature.geometry, undefined);
    assert.equal(geoFeature.geometryType, 'Polygon');
    assert.equal(geoFeature.geometryPoints, 5);
    assert.deepEqual(geoFeature.bbox, [16, 38, 17, 39]);
    assert.deepEqual(geoFeature.center, { lat: 38.5, lon: 16.5 });
    assert.match(geoFeature.geometryUrl, /^\/api\/pipeline\/deliveries\/geometry\?zone=Calabria$/);
    assert.equal(geoFeature.contourSource, null);
    assert.match(geoFeature.contour, /contour géocodé simplifié : Nominatim \(OpenStreetMap\) — Calabria/);
    assert.deepEqual(deliveriesGeometry(view, { zones: ['Calabria'] }).items[0].geometry, { type: 'Polygon', coordinates: [ring] });
    assert.match(view.layer.contour, /Calabria : contour géocodé simplifié : Nominatim/);
    assert.equal(view.catalog.outlines, 1);
    assert.match(view.catalog.position, /Calabria : position géocodée : Nominatim/);
    assert.match(view.catalog.contour, /Calabria : contour géocodé simplifié : Nominatim/);
    // La zone sans nom de lieu reste au centre du pays et le dit.
    const robots = view.layer.points.find((p) => p.id === 'demo-robots-it-20261226');
    assert.equal(robots.positionBasis, 'country-centre');
    assert.match(robots.position, /position dérivée : centre du pays/);
    const robotsFeature = view.layer.features.find((f) => f.id === 'demo-robots-it-20261226');
    assert.ok(robotsFeature, 'la livraison sans contour garde sa fiche');
    assert.equal(robotsFeature.noContour, true);
    assert.equal(robotsFeature.geometryUrl, null);
    assert.equal(robotsFeature.geometryPoints, 0);
    assert.equal(robotsFeature.geometryType, null);
    assert.equal(robotsFeature.contour, 'aucun contour');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('livraisons · une géométrie livrée est dessinée entière, sans géocodage ni plafond de points', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  try {
    const mainRing = ringAround(2.4, 48.7, 0.8, 1706);
    const geometry = { type: 'MultiPolygon', coordinates: [[mainRing], [ringAround(2.9, 48.9, 0.05, 12)]] };
    const deliveredPoints = geometryPoints(geometry);
    assert.ok(deliveredPoints > 1000);
    sample(dir, {
      id: 'idle-source-km-fr-11-20261227', theme: 'habitants',
      zone: {
        country: 'FR', type: 'region', region: '11', code: '11', label: 'Île-de-France', geometry,
        contourSource: { dataset: 'Contours administratifs (Etalab / data.gouv.fr)', level: '100m', points: deliveredPoints },
      },
      value: 12_000_000, unit: 'habitants',
      measuredAt: '2026-12-27T01:00:00.000Z', writtenAt: '2026-12-27T01:00:00.000Z',
    });
    let calls = 0;
    const geocoder = async () => { calls += 1; return []; };
    const view = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile: null, delayMs: 0 });
    assert.equal(calls, 0, 'aucun appel de géocodage quand la géométrie est livrée');
    assert.equal(zoneGeometry({ geometry }), geometry);
    const feature = view.layer.features.find((f) => f.id === 'idle-source-km-fr-11-20261227');
    assert.ok(feature, 'la livraison avec géométrie a une feature légère');
    assert.equal(feature.geometry, undefined, 'aucune géométrie dans /layer');
    assert.equal(feature.geometryType, 'MultiPolygon');
    assert.equal(feature.geometryPoints, deliveredPoints);
    assert.equal(feature.zone, 'Île-de-France');
    assert.equal(feature.value, 12_000_000);
    assert.equal(feature.unit, 'habitants');
    assert.equal(feature.source, 'Idle City');
    assert.equal(feature.agent, 'Hubu');
    assert.equal(feature.date, '2026-12-27T01:00:00.000Z');
    assert.equal(feature.contourSource.dataset, 'Contours administratifs (Etalab / data.gouv.fr)');
    assert.equal(feature.contourSource.level, '100m');
    assert.equal(feature.bbox.length, 4);
    assert.ok(feature.bbox.every(Number.isFinite));
    assert.ok(Number.isFinite(feature.center.lat) && Number.isFinite(feature.center.lon));
    assert.equal(feature.contour, `géométrie livrée — Contours administratifs (Etalab / data.gouv.fr) (100m) : MultiPolygon, ${deliveredPoints} points`);
    assert.match(feature.geometryUrl, /^\/api\/pipeline\/deliveries\/geometry\?zone=%C3%8Ele-de-France$/);
    assert.equal(view.layer.features.length, 1);
    assert.equal(view.layer.meta.outlines, 1);
    assert.equal(view.layer.meta.noContour, 0);
    assert.equal(view.catalog.outlines, 1);
    assert.match(view.layer.contour, /Île-de-France : géométrie livrée — Contours administratifs/);
    assert.match(view.catalog.contour, /Île-de-France : géométrie livrée — Contours administratifs/);
    // La couche ne contient plus de coordonnées : ni dans les features, ni dans zone.
    assert.equal(JSON.stringify(view.layer).includes('"coordinates"'), false);
    assert.equal(JSON.stringify(view.layer).includes('"geometry":'), false);
    assert.equal(view.layer.points.every((p) => p.zone && p.zone.geometry === undefined && p.zone.coordinates === undefined), true);
    assert.equal(view.deliveries.every((d) => d.zone && d.zone.geometry === undefined && d.zone.coordinates === undefined), true);
    // La géométrie à la demande est identique point pour point au fichier livré.
    const servedZone = deliveriesGeometry(view, { zones: ['Île-de-France'] });
    assert.equal(servedZone.items.length, 1);
    assert.equal(servedZone.items[0].geometryPoints, deliveredPoints);
    assert.deepEqual(servedZone.items[0].geometry, JSON.parse(fs.readFileSync(path.join(dir, 'idle-source-km-fr-11-20261227.json'), 'utf8')).zone.geometry);
    assert.deepEqual(servedZone.items[0].geometry, geometry);
    const servedId = deliveriesGeometry(view, { ids: ['idle-source-km-fr-11-20261227'] });
    assert.deepEqual(servedId.items[0].geometry, geometry);
    const point = view.layer.points.find((p) => p.id === 'idle-source-km-fr-11-20261227');
    assert.equal(point.positionBasis, 'zone-geometry');
    assert.equal(point.position, 'position lue dans la livraison');
    // La vue synchrone expose aussi la géométrie livrée par la route, sans réseau.
    const sync = deliveriesView({ dirs: [dir] });
    assert.equal(sync.layer.features.length, 1);
    assert.equal(sync.layer.features[0].geometry, undefined);
    assert.deepEqual(deliveriesGeometry(sync, { zones: ['Île-de-France'] }).items[0].geometry, geometry);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('livraisons · chaque livraison avec géométrie a sa feature (13, 14 en Polygon, 15 en MultiPolygon)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  try {
    const poly13 = { type: 'MultiPolygon', coordinates: [[ringAround(5.4, 43.5, 0.5, 600)]] };
    const poly14 = { type: 'Polygon', coordinates: [ringAround(-0.4, 49.1, 0.4, 500)] };
    const poly15 = { type: 'MultiPolygon', coordinates: [[ringAround(2.7, 45.0, 0.5, 700)], [ringAround(2.9, 45.2, 0.05, 80)]] };
    for (const [code, label, geometry] of [['13', 'Bouches-du-Rhône', poly13], ['14', 'Calvados', poly14], ['15', 'Cantal', poly15]]) {
      sample(dir, {
        id: `idle-source-km-fr-${code}-20261227`, theme: 'habitants',
        zone: { country: 'FR', type: 'departement', code, label, geometry },
        value: 100, unit: 'habitants',
        measuredAt: '2026-12-27T01:15:00.000Z', writtenAt: '2026-12-27T01:15:00.000Z',
      });
    }
    // Une livraison sans géométrie dont le lieu est géocodé par le géocodeur.
    sample(dir, { id: 'demo-pharmacies-it-18-20261216' });
    const geocoder = async () => [{
      lat: 39.0566, lon: 16.525, name: 'Calabria', label: 'Calabria, Italia', countryCode: 'IT',
      type: 'state', addresstype: 'state', importance: 0.8, placeRank: 10,
      geometry: { type: 'Polygon', coordinates: [ringAround(16.5, 38.5, 0.5, 40)] },
    }];
    const view = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile: null, delayMs: 0 });
    const byId = Object.fromEntries(view.layer.features.map((f) => [f.id, f]));
    for (const [id, geometry, type] of [
      ['idle-source-km-fr-13-20261227', poly13, 'MultiPolygon'],
      ['idle-source-km-fr-14-20261227', poly14, 'Polygon'],
      ['idle-source-km-fr-15-20261227', poly15, 'MultiPolygon'],
    ]) {
      assert.ok(byId[id], `${id} présente dans la couche`);
      assert.equal(byId[id].geometry, undefined);
      assert.equal(byId[id].geometryType, type);
      assert.equal(byId[id].geometryPoints, geometryPoints(geometry));
      assert.match(byId[id].contour, /^géométrie livrée : /);
      const served = deliveriesGeometry(view, { ids: [id] });
      assert.equal(served.items.length, 1);
      assert.equal(served.items[0].geometry.type, type);
      assert.deepEqual(served.items[0].geometry, geometry);
    }
    const group = deliveriesGeometry(view, { zones: ['Bouches-du-Rhône', 'Calvados', 'Cantal'] });
    assert.equal(group.items.length, 3);
    assert.deepEqual(group.items.map((item) => item.geometry), [poly13, poly14, poly15]);
    assert.deepEqual(group.missing, { ids: [], zones: [] });
    assert.equal(JSON.stringify(view.layer).includes('"coordinates"'), false);
    assert.ok(byId['demo-pharmacies-it-18-20261216']);
    assert.equal(view.layer.features.length, 4);
    assert.equal(view.layer.meta.outlines, view.layer.features.length);
    assert.equal(view.catalog.outlines, view.layer.features.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('livraisons · fichier relu : sans géométrie le contour géocodé simplifié sert, avec géométrie la livraison gagne', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-cache-'));
  const cacheFile = path.join(cacheDir, 'geocode.json');
  try {
    const simplified = { type: 'Polygon', coordinates: [ringAround(2.4, 48.7, 0.8, 83)] };
    fs.writeFileSync(cacheFile, JSON.stringify({
      version: 1,
      entries: {
        'FR|île-de-france': {
          ok: true, lat: 48.7, lon: 2.4, geocoder: 'Nominatim (OpenStreetMap)',
          matched: 'Île-de-France, France', geometry: simplified,
        },
      },
    }));
    const zone = { country: 'FR', type: 'region', region: '11', code: '11', label: 'Île-de-France' };
    sample(dir, {
      id: 'idle-source-km-fr-11-20261227', zone,
      measuredAt: '2026-12-27T00:53:00.000Z', writtenAt: '2026-12-27T00:53:00.000Z',
    });
    let calls = 0;
    const geocoder = async () => { calls += 1; throw new Error('le cache doit répondre'); };
    const first = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile, delayMs: 0 });
    assert.equal(calls, 0);
    assert.equal(first.layer.features.length, 1);
    assert.equal(first.layer.features[0].geometry, undefined);
    assert.equal(first.layer.features[0].geometryType, 'Polygon');
    assert.equal(first.layer.features[0].geometryPoints, geometryPoints(simplified));
    assert.match(first.layer.features[0].contour, /contour géocodé simplifié : Nominatim \(OpenStreetMap\) — Île-de-France, France/);
    assert.deepEqual(deliveriesGeometry(first, { zones: ['Île-de-France'] }).items[0].geometry, simplified);
    assert.match(first.layer.contour, /Île-de-France : contour géocodé simplifié/);
    // Le fichier de livraison est réécrit avec sa géométrie complète : elle est relue et gagne sur le cache.
    const fullGeometry = { type: 'MultiPolygon', coordinates: [[ringAround(2.4, 48.7, 0.8, 1706)]] };
    sample(dir, {
      id: 'idle-source-km-fr-11-20261227',
      zone: {
        ...zone, geometry: fullGeometry,
        contourSource: { dataset: 'Contours administratifs (Etalab / data.gouv.fr)', level: '100m', points: geometryPoints(fullGeometry) },
      },
      measuredAt: '2026-12-27T00:53:00.000Z', writtenAt: '2026-12-27T01:20:00.000Z',
    });
    const second = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile, delayMs: 0 });
    assert.equal(calls, 0);
    assert.equal(second.layer.features.length, 1);
    assert.equal(second.layer.features[0].geometry, undefined);
    assert.equal(second.layer.features[0].geometryType, 'MultiPolygon');
    assert.ok(second.layer.features[0].geometryPoints > 1000);
    assert.deepEqual(deliveriesGeometry(second, { zones: ['Île-de-France'] }).items[0].geometry, fullGeometry);
    assert.match(second.layer.features[0].contour, /^géométrie livrée — /);
    assert.equal(second.layer.meta.outlines, 1);
    assert.equal(second.catalog.outlines, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('livraisons · géocodage en échec : repli centre du pays, écrit dans la fiche', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  try {
    sample(dir);
    const geocoder = async () => { throw new Error('HTTP 503'); };
    const view = await deliveriesResolved({ dirs: [dir], geocoder, cacheFile: null, delayMs: 0 });
    const point = view.layer.points[0];
    assert.equal(point.positionBasis, 'country-centre');
    assert.equal(point.positionSource, 'Natural Earth 1:10m (country-centre)');
    assert.match(point.position, /position dérivée : centre du pays/);
    assert.match(point.position, /Calabria/);
    assert.match(view.catalog.position, /position dérivée : centre du pays/);
    assert.equal(view.layer.features.length, 1, 'une fiche légère pour le pays sans contour');
    const feature = view.layer.features[0];
    assert.equal(feature.noContour, true);
    assert.equal(feature.geometryUrl, null);
    assert.equal(feature.geometryPoints, 0);
    assert.equal(feature.geometryType, null);
    assert.equal(feature.contour, 'aucun contour');
    assert.equal(view.layer.meta.outlines, 0);
    assert.equal(view.layer.meta.noContour, 1);
    assert.equal(view.catalog.outlines, 0);
    const missing = deliveriesGeometry(view, { ids: ['demo-pharmacies-it-18-20261216'] });
    assert.equal(missing.count, 0);
    assert.deepEqual(missing.missing.ids, ['demo-pharmacies-it-18-20261216']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('livraisons · route de géométrie : cache HTTP, 304, identique au fichier, /layer sans coordonnées', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deliveries-'));
  const previous = process.env.GEV_DELIVERIES_DIR;
  const geometry = { type: 'MultiPolygon', coordinates: [[ringAround(7.5, 45.0, 0.5, 120)]] };
  try {
    sample(dir, {
      id: 'idle-source-km-it-01-20261227', theme: 'habitants',
      zone: {
        country: 'IT', type: 'region', region: '01', code: '01', label: 'Piemonte', geometry,
        contourSource: { dataset: 'ISTAT', level: 'non généralisé', points: geometryPoints(geometry) },
      },
      measuredAt: '2026-12-27T01:00:00.000Z', writtenAt: '2026-12-27T01:00:00.000Z',
    });
    process.env.GEV_DELIVERIES_DIR = dir;
    const controllers = await import('./controllers/deliveries.mjs');
    const fakeRes = () => {
      const out = { status: 0, headers: {}, body: '' };
      out.writeHead = (status, headers) => { out.status = status; out.headers = headers; };
      out.end = (chunk) => { if (chunk) out.body += chunk; };
      out.destroy = () => {};
      return out;
    };
    const layerRes = fakeRes();
    await controllers.layer({ method: 'GET', headers: {} }, layerRes, new URL('http://local/api/pipeline/deliveries/layer?id=deliveries'));
    assert.equal(layerRes.status, 200);
    const layer = JSON.parse(layerRes.body);
    assert.equal(JSON.stringify(layer).includes('"coordinates"'), false, '/layer sans coordonnées');
    assert.equal(JSON.stringify(layer).includes('"geometry":'), false, '/layer sans géométrie');
    const feature = layer.features.find((f) => f.id === 'idle-source-km-it-01-20261227');
    assert.ok(feature);
    assert.equal(feature.geometryPoints, geometryPoints(geometry));
    assert.equal(feature.geometryType, 'MultiPolygon');
    assert.equal(feature.zone, 'Piemonte');
    assert.equal(feature.geometryUrl, '/api/pipeline/deliveries/geometry?zone=Piemonte');
    // Un petit groupe de zones (dont une inconnue) : géométrie entière, cache HTTP, ETag.
    const geoRes = fakeRes();
    await controllers.geometry({ method: 'GET', headers: {} }, geoRes, new URL('http://local/api/pipeline/deliveries/geometry?zone=Piemonte&zone=Inconnue'));
    assert.equal(geoRes.status, 200);
    assert.match(String(geoRes.headers['Cache-Control']), /public/);
    assert.match(String(geoRes.headers['Cache-Control']), /max-age=/);
    assert.ok(geoRes.headers.ETag);
    const payload = JSON.parse(geoRes.body);
    assert.equal(payload.schema, 'delivery-geometry/1');
    const fileGeometry = JSON.parse(fs.readFileSync(path.join(dir, 'idle-source-km-it-01-20261227.json'), 'utf8')).zone.geometry;
    assert.deepEqual(payload.items[0].geometry, fileGeometry);
    assert.equal(payload.items[0].geometryPoints, geometryPoints(geometry));
    assert.deepEqual(payload.missing, { ids: [], zones: ['Inconnue'] });
    const cached = fakeRes();
    await controllers.geometry({ method: 'GET', headers: { 'if-none-match': geoRes.headers.ETag } }, cached, new URL('http://local/api/pipeline/deliveries/geometry?zone=Piemonte&zone=Inconnue'));
    assert.equal(cached.status, 304);
    assert.equal(cached.body, '');
    const byId = fakeRes();
    await controllers.geometry({ method: 'GET', headers: {} }, byId, new URL('http://local/api/pipeline/deliveries/geometry?ids=idle-source-km-it-01-20261227,absent'));
    const byIdPayload = JSON.parse(byId.body);
    assert.deepEqual(byIdPayload.items[0].geometry, geometry);
    assert.deepEqual(byIdPayload.missing.ids, ['absent']);
    const bad = fakeRes();
    await controllers.geometry({ method: 'GET', headers: {} }, bad, new URL('http://local/api/pipeline/deliveries/geometry'));
    assert.equal(bad.status, 400);
    // Une livraison qui arrive invalide le cache de la couche au passage suivant.
    sample(dir, {
      id: 'country-fr-20261227', theme: 'habitants',
      zone: { country: 'FR', scope: 'country', label: 'France' },
      value: 68_000_000, unit: 'habitants',
      measuredAt: '2026-12-27T01:05:00.000Z', writtenAt: '2026-12-27T01:05:00.000Z',
    });
    const layerRes2 = fakeRes();
    await controllers.layer({ method: 'GET', headers: {} }, layerRes2, new URL('http://local/api/pipeline/deliveries/layer'));
    assert.equal(layerRes2.status, 200);
    const layer2 = JSON.parse(layerRes2.body);
    assert.equal(layer2.count, 2);
    assert.equal(layer2.features.length, 2);
    assert.equal(layer2.meta.outlines, 1);
    assert.equal(layer2.meta.noContour, 1);
    const france = layer2.features.find((f) => f.id === 'country-fr-20261227');
    assert.equal(france.noContour, true);
    assert.equal(france.geometryUrl, null);
    assert.equal(france.contour, 'aucun contour');
    // Une livraison en cours d'écriture ne fait pas échouer la couche ; elle est
    // lue proprement au passage suivant, quand le fichier est complet.
    const partialFile = path.join(dir, 'arrivee-en-cours.json');
    fs.writeFileSync(partialFile, '{"schema":"atlas-delivery/1","id":"country-be-20261227"');
    const layerRes3 = fakeRes();
    await controllers.layer({ method: 'GET', headers: {} }, layerRes3, new URL('http://local/api/pipeline/deliveries/layer'));
    assert.equal(layerRes3.status, 200);
    const layer3 = JSON.parse(layerRes3.body);
    assert.equal(layer3.count, 2);
    assert.equal(layer3.meta.errors, 1);
    fs.writeFileSync(partialFile, JSON.stringify({
      schema: 'atlas-delivery/1', id: 'country-be-20261227', theme: 'habitants',
      zone: { country: 'BE', scope: 'country', label: 'Belgique' },
      value: 11_000_000, unit: 'habitants',
      measuredAt: '2026-12-27T01:06:00.000Z', writtenAt: '2026-12-27T01:06:00.000Z',
      source: { name: 'Idle City', dataset: 'Test' },
      bureau: { id: 'analyses', label: 'Bureau des analyses' }, agent: { id: 'hubu', name: 'Hubu' },
      task: { id: 4, titre: 'Produire les données.' },
    }));
    const layerRes4 = fakeRes();
    await controllers.layer({ method: 'GET', headers: {} }, layerRes4, new URL('http://local/api/pipeline/deliveries/layer'));
    assert.equal(layerRes4.status, 200);
    const layer4 = JSON.parse(layerRes4.body);
    assert.equal(layer4.count, 3);
    assert.equal(layer4.meta.errors, 0);
    assert.ok(layer4.features.some((f) => f.id === 'country-be-20261227' && f.noContour === true));
  } finally {
    if (previous === undefined) delete process.env.GEV_DELIVERIES_DIR;
    else process.env.GEV_DELIVERIES_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

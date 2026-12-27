import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deliveriesResolved, deliveriesView, discoverDeliveries, geometryPoints, zoneGeometry, zonePlace, zonePoint } from './deliveries.mjs';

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
    // La région est aussi publiée comme forme, pas seulement comme point.
    assert.equal(view.layer.features.length, 1);
    assert.equal(view.layer.features[0].geometry.type, 'Polygon');
    assert.match(view.layer.features[0].contour, /contour géocodé simplifié : Nominatim \(OpenStreetMap\) — Calabria/);
    assert.match(view.layer.contour, /Calabria : contour géocodé simplifié : Nominatim/);
    assert.equal(view.catalog.outlines, 1);
    assert.match(view.catalog.position, /Calabria : position géocodée : Nominatim/);
    assert.match(view.catalog.contour, /Calabria : contour géocodé simplifié : Nominatim/);
    // La zone sans nom de lieu reste au centre du pays et le dit.
    const robots = view.layer.points.find((p) => p.id === 'demo-robots-it-20261226');
    assert.equal(robots.positionBasis, 'country-centre');
    assert.match(robots.position, /position dérivée : centre du pays/);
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
    assert.ok(feature, 'la livraison avec géométrie a une feature');
    assert.equal(feature.geometry.type, 'MultiPolygon');
    assert.equal(geometryPoints(feature.geometry), deliveredPoints);
    assert.equal(feature.geometry.coordinates.length, 2);
    assert.deepEqual(feature.geometry, geometry);
    assert.equal(feature.contour, `géométrie livrée — Contours administratifs (Etalab / data.gouv.fr) (100m) : MultiPolygon, ${deliveredPoints} points`);
    assert.equal(view.layer.features.length, 1);
    assert.equal(view.layer.meta.outlines, 1);
    assert.equal(view.catalog.outlines, 1);
    assert.match(view.layer.contour, /Île-de-France : géométrie livrée — Contours administratifs/);
    assert.match(view.catalog.contour, /Île-de-France : géométrie livrée — Contours administratifs/);
    const point = view.layer.points.find((p) => p.id === 'idle-source-km-fr-11-20261227');
    assert.equal(point.positionBasis, 'zone-geometry');
    assert.equal(point.position, 'position lue dans la livraison');
    // La vue synchrone dessine aussi la géométrie livrée, sans réseau.
    const sync = deliveriesView({ dirs: [dir] });
    assert.equal(sync.layer.features.length, 1);
    assert.deepEqual(sync.layer.features[0].geometry, geometry);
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
      assert.equal(byId[id].geometry.type, type);
      assert.deepEqual(byId[id].geometry, geometry);
      assert.match(byId[id].contour, /^géométrie livrée : /);
    }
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
    assert.equal(first.layer.features[0].geometry.type, 'Polygon');
    assert.equal(geometryPoints(first.layer.features[0].geometry), geometryPoints(simplified));
    assert.match(first.layer.features[0].contour, /contour géocodé simplifié : Nominatim \(OpenStreetMap\) — Île-de-France, France/);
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
    assert.equal(second.layer.features[0].geometry.type, 'MultiPolygon');
    assert.ok(geometryPoints(second.layer.features[0].geometry) > 1000);
    assert.deepEqual(second.layer.features[0].geometry, fullGeometry);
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
    assert.equal(view.layer.features.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

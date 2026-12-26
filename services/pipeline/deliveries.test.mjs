import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deliveriesResolved, deliveriesView, discoverDeliveries, zonePlace, zonePoint } from './deliveries.mjs';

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
    assert.equal(view.catalog.outlines, 1);
    assert.match(view.catalog.position, /Calabria : position géocodée : Nominatim/);
    // La zone sans nom de lieu reste au centre du pays et le dit.
    const robots = view.layer.points.find((p) => p.id === 'demo-robots-it-20261226');
    assert.equal(robots.positionBasis, 'country-centre');
    assert.match(robots.position, /position dérivée : centre du pays/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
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

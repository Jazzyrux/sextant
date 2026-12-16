import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { mineralFallbackPoint } from '../scripts/atlas-read-complete.mjs';

const HEADER = [
  'dep_id',
  'url',
  'mrds_id',
  'site_name',
  'latitude',
  'longitude',
  'country',
  'state',
  'county',
  'commod1',
  'dev_stat',
  'dep_type',
];
const SPEC = {
  url: 'https://mrdata.usgs.gov/mrds/mrds.csv',
  lat: 'latitude',
  lon: 'longitude',
  title: 'site_name',
  meta: ['country', 'state', 'county', 'commod1', 'dev_stat', 'dep_type'],
};
const countryIndex = {
  matchText(name) {
    if (name === 'United States') {
      return {
        entry: {
          name: 'United States of America',
          iso3: 'USA',
          lat: 39.538479,
          lon: -97.482602,
        },
      };
    }
    return null;
  },
};

test('minerais : ligne sans coordonnée mais avec pays -> centre du pays, preuve complète', () => {
  const row = [
    '10025005',
    'https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id=10025005',
    'ISM0757',
    'Cumberland Island',
    '',
    '',
    'United States',
    'Georgia',
    'Camden',
    'Zirconium, Titanium',
    '',
    'Beach Placer',
  ];
  const result = mineralFallbackPoint({ header: HEADER, row, spec: SPEC, countryIndex });
  assert.ok(result.point);
  assert.equal(result.point.lat, 39.538479);
  assert.equal(result.point.lon, -97.482602);
  assert.equal(result.point.derived, true);
  assert.equal(result.point.basis, 'pays-derive');
  assert.equal(result.point.count, 1);
  assert.equal(result.point.proof.kind, 'pays');
  assert.equal(result.point.proof.field, 'country');
  assert.equal(result.point.proof.country, 'United States of America');
  assert.equal(result.point.proof.url, row[1]);
  assert.match(result.point.proof.precision, /pas le gisement/);
  assert.equal(result.point.proofs.length, 1);
  for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    assert.ok(typeof result.point.proof[field] === 'string' && result.point.proof[field].length > 0, field);
  }
});

test('minerais : ligne sans coordonnée ni pays -> blocage nommé avec identifiant', () => {
  const row = [
    '10400136',
    'https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id=10400136',
    '',
    'Anita de Tibilos',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ];
  const result = mineralFallbackPoint({ header: HEADER, row, spec: SPEC, countryIndex });
  assert.equal(result.point, undefined);
  assert.equal(result.blocked.key, '10400136');
  assert.match(result.blocked.cause, /sans latitude\/longitude ni pays publié/);
  assert.match(result.blocked.cause, /Anita de Tibilos/);
});

test('minerais : pays publié mais inconnu de Natural Earth -> blocage nommé', () => {
  const row = [
    '99999999',
    'https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id=99999999',
    '',
    'Test',
    '',
    '',
    'Atlantide',
    '',
    '',
    '',
    '',
    '',
  ];
  const result = mineralFallbackPoint({ header: HEADER, row, spec: SPEC, countryIndex });
  assert.equal(result.point, undefined);
  assert.match(result.blocked.cause, /pays « Atlantide » sans centre Natural Earth valide/);
});

test('minerais : nbval 100/100 sur le relevé publié, points dérivés avec preuve valide', (t) => {
  const file = 'public/data/layers/minerals.json';
  if (!fs.existsSync(file)) {
    t.skip('relevé minerals absent');
    return;
  }
  const header = JSON.parse(fs.readFileSync(file, 'utf8'));
  const points = [];
  for (const part of header.parts || []) {
    const payload = JSON.parse(fs.readFileSync(`public/data/layers/${part.file}`, 'utf8'));
    points.push(...(payload.points || []));
  }
  assert.equal(points.length, header.count);
  assert.equal(header.derived.total, 304632);
  assert.equal(header.derived.placed, points.length);
  assert.equal(header.derived.blocked.count, header.derived.blocked.entries.length);
  assert.equal(header.derived.placed + header.derived.blocked.count, header.derived.total);
  assert.equal(header.derived.derivedPoints, 17);
  assert.equal(header.derived.blocked.count, 2);
  const derived = points.filter((point) => point.derived === true);
  assert.equal(derived.length, 17);
  for (const point of derived) {
    assert.ok(point.proof && typeof point.proof === 'object');
    assert.ok(['pays-derive', 'point-derive', 'zone-derive'].includes(point.basis), point.basis);
    assert.ok(Array.isArray(point.proofs) && point.proofs.length >= 1);
    for (const proof of point.proofs) {
      for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
        assert.ok(typeof proof[field] === 'string' && proof[field].length > 0, field);
      }
    }
  }
  let seed = 0x5eed1234;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  let valid = 0;
  for (let i = 0; i < 100; i += 1) {
    const point = points[Math.floor(random() * points.length)];
    assert.ok(Number.isFinite(point.lat) && Math.abs(point.lat) <= 90);
    assert.ok(Number.isFinite(point.lon) && Math.abs(point.lon) <= 180);
    assert.ok(Math.abs(point.lat) > 0.0001 || Math.abs(point.lon) > 0.0001);
    valid += 1;
  }
  assert.equal(valid, 100);
  t.diagnostic('minerals : nbval 100/100, 17 points dérivés avec preuve, 2 blocages nommés');
});

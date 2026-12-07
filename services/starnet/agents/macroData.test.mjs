import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countyAt,
  coverageOf,
  parseChinaPostal,
  parseCommunePoints,
  parseCountyCsv,
  parseDelimited,
  pointInWkt,
  queryMacroPoints,
  wktCentroid,
  wktRings,
} from './macroData.js';

const csv = [
  'county,county_code,city,province,popu_2020,household_2020,coord',
  '"东城区","110101","北京市","北京市","708829","2.33","POLYGON((116.3 39.8,116.5 39.8,116.5 40.0,116.3 40.0,116.3 39.8))"',
].join('\n');

const postal = [
  'CN\t100000\tInside\tBeijing\t01\tBeijing Shi\t1101\tDongcheng Qu\t1101\t39.9\t116.4\t1',
  'CN\t999999\tOutside\tBeijing\t01\tBeijing Shi\t1101\t\t\t41.0\t100.0\t1',
].join('\n');

test('the parser keeps quoted commas and embedded newlines', () => {
  const rows = parseDelimited('a,b\n"hello, world","two\nlines"');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['hello, world', 'two\nlines'],
  ]);
});

test('the commune parser refuses a point without an official centre', () => {
  const points = parseCommunePoints([
    {
      nom: 'Paris',
      code: '75056',
      codesPostaux: ['75001', '75002'],
      population: 2103778,
      centre: { coordinates: [2.347, 48.8589] },
    },
    {
      nom: 'Sans centre',
      code: '00000',
      codesPostaux: ['00000'],
      population: 10,
    },
  ]);
  assert.equal(points.length, 1);
  assert.equal(points[0].population, 2103778);
  assert.equal(points[0].populationBasis, 'commune-rp');
  assert.equal(points[0].positionEstimated, false);
  assert.equal(points[0].postalCode, null);
  assert.deepEqual(points[0].postalCodes, ['75001', '75002']);
});

test('the county CSV supplies both population and a WKT polygon', () => {
  const counties = parseCountyCsv(csv);
  assert.equal(counties.length, 1);
  assert.equal(counties[0].county, '东城区');
  assert.equal(counties[0].population, 708829);
  assert.equal(
    wktRings(
      'POLYGON((116.3 39.8,116.5 39.8,116.5 40.0,116.3 40.0,116.3 39.8))',
    ).length,
    1,
  );
  assert.equal(countyAt(116.4, 39.9, counties)?.countyCode, '110101');
  assert.equal(countyAt(100, 41, counties), null);
});

test('a polygon with holes keeps every ring', () => {
  const rings = wktRings(
    'POLYGON((0 0,2 0,2 2,0 2,0 0),(0.5 0.5,1.5 0.5,1.5 1.5,0.5 1.5,0.5 0.5))',
  );
  assert.equal(rings.length, 2);
});

test('the county centroid is computed from the official WKT vertices', () => {
  const centroid = wktCentroid('POLYGON((0 0,2 0,2 2,0 2,0 0))');
  assert.equal(centroid.lon, 0.8);
  assert.equal(centroid.lat, 0.8);
  assert.equal(
    pointInWkt(1, 1, wktRings('POLYGON((0 0,2 0,2 2,0 2,0 0))')),
    true,
  );
  assert.equal(
    pointInWkt(3, 1, wktRings('POLYGON((0 0,2 0,2 2,0 2,0 0))')),
    false,
  );
});

test('a Chinese postal point receives a county population, or null', () => {
  const counties = parseCountyCsv(csv);
  const points = parseChinaPostal(postal, counties);
  assert.equal(points.length, 2);
  assert.equal(points[0].population, 708829);
  assert.equal(points[0].householdSize, 2.33);
  assert.equal(points[0].populationBasis, 'county-census-2020');
  assert.equal(points[0].positionBasis, 'geonames-postal-centroid');
  assert.equal(points[0].positionEstimated, true);
  assert.equal(points[1].population, null);
  assert.equal(points[1].populationBasis, null);
});

test('coverage and queries never invent a missing value', () => {
  const counties = parseCountyCsv(csv);
  const points = parseChinaPostal(postal, counties);
  const coverage = coverageOf(points);
  assert.equal(coverage.points, 2);
  assert.equal(coverage.withPopulation, 1);
  assert.equal(coverage.withHouseholdSize, 1);
  assert.equal(coverage.byCountry.CN, 2);
  const filtered = queryMacroPoints(
    { points },
    { country: 'CN', bbox: [116, 39, 117, 40], limit: 1 },
  );
  assert.equal(filtered.total, 1);
  assert.equal(filtered.returned, 1);
  assert.equal(filtered.truncated, false);
  assert.equal(filtered.points[0].name, 'Inside');
});

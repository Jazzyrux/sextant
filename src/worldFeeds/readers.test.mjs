import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_POINTS,
  geometryPoint,
  readAdsb,
  readArray,
  readEntry,
  readEonet,
  readFeedItems,
  readGeoJson,
  readOpen511,
} from './readers.mjs';

test('a GeoJSON point stays a point, a polygon becomes its centroid', () => {
  assert.deepEqual(
    geometryPoint({ type: 'Point', coordinates: [2.35, 48.85] }),
    { lon: 2.35, lat: 48.85 },
  );
  assert.deepEqual(
    geometryPoint({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    }),
    { lon: 1, lat: 1 },
  );
  assert.equal(geometryPoint({ type: 'Point', coordinates: ['x', 'y'] }), null);
  assert.equal(geometryPoint(null), null);
});

test('EONET reads its latest geometry, and skips an event without one', () => {
  const result = readEonet({
    events: [
      {
        title: 'Wildfire',
        categories: [{ title: 'Wildfires' }],
        geometry: [{ type: 'Point', coordinates: [-120.5, 39.1] }],
      },
      { title: 'No point', geometry: [] },
    ],
  });
  assert.equal(result.count, 1);
  assert.deepEqual(result.points[0], {
    lon: -120.5,
    lat: 39.1,
    title: 'Wildfire',
    meta: 'Wildfires',
  });
});

test('NWS alerts keep their point and their headline', () => {
  const result = readGeoJson({
    features: [
      {
        properties: { headline: 'Severe Thunderstorm', severity: 'Severe' },
        geometry: { type: 'Point', coordinates: [-97.5, 35.4] },
      },
      { properties: {}, geometry: null },
    ],
  });
  assert.equal(result.count, 1);
  assert.equal(result.points[0].title, 'Severe Thunderstorm');
});

test('Open511 events read the geography they publish', () => {
  const result = readOpen511({
    events: [
      {
        event_type: 'INCIDENT',
        geography: { type: 'Point', coordinates: [-123.1, 49.2] },
        roads: [{ name: 'Highway 1' }],
      },
    ],
  });
  assert.equal(result.count, 1);
  assert.equal(result.points[0].meta, 'Highway 1');
});

test('the aircraft reader keeps positions, and the military reader filters the flag', () => {
  const document = {
    ac: [
      { flight: 'AFR123', lat: 48.9, lon: 2.4, dbFlags: 0 },
      { flight: 'RCH456', lat: 49.1, lon: 2.6, dbFlags: 1 },
      { flight: 'NOPOS', lat: null, lon: null },
    ],
  };
  assert.equal(readAdsb(document).count, 2);
  const military = readAdsb(document, { militaryOnly: true });
  assert.equal(military.count, 1);
  assert.equal(military.points[0].title, 'RCH456');
});

test('a JSON array is count-only, and so is a feed document', () => {
  assert.deepEqual(readArray([{ a: 1 }, { a: 2 }]), { count: 2, points: [] });
  assert.equal(readFeedItems('<rss><channel><item/><item/></channel></rss>').count, 2);
  assert.equal(
    readFeedItems('<feed><entry/><entry/><entry/></feed>').count,
    3,
  );
  assert.throws(() => readFeedItems('<html></html>'), /RSS|Atom/);
  assert.throws(() => readArray({}), /tableau/);
});

test('the reader cap is applied, not a silent truncation of the count', () => {
  const features = Array.from({ length: MAX_POINTS + 5 }, (_, index) => ({
    properties: {},
    geometry: { type: 'Point', coordinates: [index / 100, 1] },
  }));
  const result = readGeoJson({ features });
  assert.equal(result.count, MAX_POINTS + 5);
  assert.equal(result.points.length, MAX_POINTS);
});

test('an unknown reader is an error, never an empty result', () => {
  assert.throws(() => readEntry({ reader: 'mystery' }, {}), /lecteur inconnu/);
});

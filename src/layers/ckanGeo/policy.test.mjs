import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ckanGeoFeatureLabel,
  ckanGeoFeatureTitle,
  CKAN_GEOJSON_FILL,
  CKAN_GEOJSON_STROKE,
} from './policy.js';

test('a GeoJSON feature is labelled from its own properties', () => {
  assert.equal(ckanGeoFeatureLabel({ properties: { name: 'Lyon' } }), 'Lyon');
  assert.equal(ckanGeoFeatureLabel({ properties: { title: 'Flood' } }), 'Flood');
  assert.equal(
    ckanGeoFeatureLabel({ properties: { ckanResource: 'communes' } }),
    'communes',
  );
  assert.equal(
    ckanGeoFeatureLabel({ geometry: { type: 'Polygon' } }),
    'Polygon',
  );
  assert.equal(ckanGeoFeatureLabel({}), 'GeoJSON');
});

test('the feature title keeps its dataset and resource', () => {
  assert.equal(
    ckanGeoFeatureTitle({
      properties: { name: 'Lyon', ckanDataset: 'Communes', ckanResource: 'r1' },
    }),
    'Lyon · Communes · r1',
  );
  assert.equal(ckanGeoFeatureTitle({}), 'GeoJSON');
});

test('the layer uses the same stroke and fill', () => {
  assert.equal(CKAN_GEOJSON_STROKE, '#ffd166');
  assert.equal(CKAN_GEOJSON_FILL, '#ffd166');
});

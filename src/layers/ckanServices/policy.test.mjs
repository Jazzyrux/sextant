import assert from 'node:assert/strict';
import test from 'node:test';

import { ckanWmsLayers, ckanWmsServiceUrl } from './policy.js';

test('a GetCapabilities WMS URL becomes a GetMap service URL', () => {
  const url = ckanWmsServiceUrl(
    'https://data.smartdublin.ie/geoserver/sd/DLR%20Roads/wms?service=WMS&request=GetCapabilities&layers=sd%3ADLR+Roads',
  );
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('request'), null);
  assert.equal(parsed.searchParams.get('service'), 'WMS');
  assert.equal(parsed.searchParams.get('layers'), 'sd:DLR Roads');
  assert.equal(
    ckanWmsLayers({
      url,
      name: 'ignored',
    }),
    'sd:DLR Roads',
  );
});

test('a WMS URL without a layers parameter falls back to the resource name', () => {
  assert.equal(
    ckanWmsServiceUrl('https://example.test/wms?request=GetCapabilities'),
    'https://example.test/wms?service=WMS',
  );
  assert.equal(ckanWmsLayers({ name: 'flood zones' }), 'flood zones');
});

// The layer filter is a view, not a layer operation.
//
// Hiding a filtered layer must only hide its data source. `enabled`, the params
// lane and the snapshot stay untouched, so restoring is instant (no refetch) and
// a scene captured while a filter is active still records the layer as enabled
// with its measure. These pins fail if setFilterHidden ever starts disabling the
// layer, clearing entities or rewriting params.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createLiveLayer } from './layer.mjs';

function makeLayer() {
  const layer = createLiveLayer({
    id: 'demo-filter',
    name: 'Demo Filter',
    family: 'Météo et aléas',
    protocol: 'http-json',
    url: 'https://example.com/demo-filter.json',
    logic: 'test fixture',
    tracks: 'nothing',
  });
  const added = [];
  layer.init({ dataSources: { add: (dataSource) => added.push(dataSource) } });
  return { layer, added };
}

test('a filter hides the data source without changing params or snapshot', () => {
  const { layer, added } = makeLayer();
  layer.setParams({ displayMode: 'heat', heatMeasure: 'cloud_cover' });
  layer.enable();
  const dataSource = layer.dataSource;
  const params = layer.getParams();
  const snapshot = layer.getSnapshot();

  assert.equal(added.length, 1);
  assert.equal(dataSource.show, true);

  layer.setFilterHidden(true);
  assert.equal(dataSource.show, false);
  assert.equal(layer.filterHidden, true);
  assert.deepEqual(layer.getParams(), params);
  assert.equal(layer.getSnapshot(), snapshot);
  assert.equal(layer.getStats().displayMode, 'heat');
  assert.equal(layer.getStats().measure, 'cloud_cover');

  layer.setFilterHidden(false);
  assert.equal(dataSource.show, true);
  assert.deepEqual(layer.getParams(), params);
});

test('a disabled layer stays hidden whatever the filter says', () => {
  const { layer } = makeLayer();
  layer.enable();
  const dataSource = layer.dataSource;
  layer.disable();

  layer.setFilterHidden(true);
  assert.equal(dataSource.show, false);
  layer.setFilterHidden(false);
  assert.equal(dataSource.show, false);

  layer.setFilterHidden(true);
  layer.enable();
  // Hidden survives enable: the view filter keeps the drawing off, but the
  // layer itself is enabled again (its params and data are live).
  assert.equal(dataSource.show, false);
  assert.equal(layer.getStats().displayMode, 'points');
  layer.setFilterHidden(false);
  assert.equal(dataSource.show, true);
});

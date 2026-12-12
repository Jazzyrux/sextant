import assert from 'node:assert/strict';
import test from 'node:test';

import { createAustraliaLayers } from './index.js';

function host() {
  const calls = { visible: [], entries: [], cleared: [] };
  return {
    calls,
    setVisible(id, value) {
      calls.visible.push([id, value]);
    },
    setEntries(id, entries) {
      calls.entries.push([id, entries]);
    },
    clearSource(id) {
      calls.cleared.push(id);
    },
  };
}

test('les quatre couches AU du registre se montent sans réseau et exposent leur fiche', () => {
  const overlayHost = host();
  const layers = createAustraliaLayers({ overlayHost }).filter((layer) =>
    layer.id.startsWith('au-asic') || layer.id.startsWith('au-abn'),
  );
  assert.equal(layers.length, 4);
  assert.deepEqual(
    layers.map((layer) => layer.id),
    ['au-asic-companies', 'au-abn-bulk', 'au-abn-lookup', 'au-asic-gazette'],
  );
  for (const layer of layers) {
    assert.equal(layer.panelGroup, 'Australie — registre et données');
    assert.match(layer.source, /ASIC|ABR\/ATO|ATO/);
    assert.equal(layer.getStats().count, 0);
    assert.equal(layer.getStats().countLabel, '', 'éteinte, aucun point annoncé');
    assert.deepEqual(layer.getAnalystRecords(), []);
    const info = layer.getRowControls().info;
    assert.match(info, /AU-S03, AU-S13/);
    assert.match(info, /Privacy Act 1988/);
    assert.match(info, /points non testés/);
    assert.match(info, /point dérivé/i);
  }
  const asic = layers[0];
  assert.equal(asic.enable(), true);
  assert.equal(asic.getStats().count, 1);
  assert.match(asic.getStats().countLabel, /point dérivé/);
  assert.match(asic.getStats().countLabel, /hebdomadaire \(mardi\)/);
  assert.equal(asic.getStats().lastUpdate, Date.parse('2026-12-09T01:07:20Z'));
  const [fiche] = asic.getAnalystRecords();
  assert.equal(fiche.id, 'au-asic-companies');
  assert.equal(fiche.derived, true);
  assert.equal(fiche.point.coordinatePublished, false);
  assert.deepEqual(fiche.forbiddenCitations, ['AU-S03', 'AU-S13']);
  assert.ok(
    overlayHost.calls.visible.some(([id]) => id === 'au-asic-companies'),
  );
  assert.equal(asic.disable(), true);
  assert.deepEqual(asic.getAnalystRecords(), []);
});

test('un hôte d’overlay est obligatoire', () => {
  assert.throws(() => createAustraliaLayers(), TypeError);
  assert.throws(() => createAustraliaLayers({}), TypeError);
});

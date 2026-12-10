import test from 'node:test';
import assert from 'node:assert/strict';

import { parseWeatherCapabilities } from './metadata.js';
import { PRODUCTS } from './products.js';

const NOW = Date.parse('2026-09-16T03:00:00.000Z');
const LAYER = PRODUCTS.radar.layer;

function capabilities({
  name = LAYER,
  west = '-130',
  south = '20',
  east = '-60',
  north = '55',
  dimension = '<Dimension name="time" units="ISO8601" default="2026-09-16T02:45:00Z">2026-09-16T02:45:00Z,2026-09-16T02:50:00Z</Dimension>',
  nested = false,
} = {}) {
  const leaf = `<Layer><Name>${name}</Name>
<EX_GeographicBoundingBox>
<westBoundLongitude>${west}</westBoundLongitude>
<southBoundLatitude>${south}</southBoundLatitude>
<eastBoundLongitude>${east}</eastBoundLongitude>
<northBoundLatitude>${north}</northBoundLatitude>
</EX_GeographicBoundingBox>
${dimension}
</Layer>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities><Capability><Layer><Title>nowCOAST</Title>
${nested ? `<Layer><Name>parent</Name>${leaf}</Layer>` : leaf}
</Layer></Capability></WMS_Capabilities>`;
}

test('les bornes et les heures utiles sortent du XML', () => {
  const value = parseWeatherCapabilities(capabilities(), 'radar', NOW);
  assert.deepEqual(value.bounds, {
    west: -130,
    south: 20,
    east: -60,
    north: 55,
  });
  assert.deepEqual(value.times, [
    '2026-09-16T02:45:00.000Z',
    '2026-09-16T02:50:00.000Z',
  ]);
  assert.equal(value.allowedTimes.at(-1), '2026-09-16T02:50:00.000Z');
});

test('un document mal formé est refusé', () => {
  for (const xml of [
    '<!DOCTYPE x [<!ENTITY a "b">]><WMS_Capabilities/>',
    capabilities({ name: 'another_layer' }),
    capabilities({ west: '10', east: '-10' }),
    capabilities({ dimension: '' }),
    capabilities({ dimension: '<Dimension name="elevation">0</Dimension>' }),
    capabilities({
      dimension: '<Dimension name="time" units="seconds">0</Dimension>',
    }),
    capabilities({
      dimension:
        '<Dimension name="time" units="ISO8601" default="2026-09-16T02:45:00Z">2026-09-16T02:45:00Z</Dimension>',
    }).replace(
      'default="2026-09-16T02:45:00Z"',
      'default="2026-09-16T02:30:00Z"',
    ),
    '',
    42,
  ])
    assert.throws(
      () => parseWeatherCapabilities(xml, 'radar', NOW),
      /invalid_weather_metadata/,
    );
});

test('une couche imbriquée est ignorée, pas fusionnée', () => {
  const value = parseWeatherCapabilities(
    capabilities({ nested: true }),
    'radar',
    NOW,
  );
  assert.equal(value.bounds.west, -130);
});

test('des observations trop vieilles sont refusées', () => {
  const stale = capabilities({
    dimension:
      '<Dimension name="time" units="ISO8601" default="2026-09-14T02:45:00Z">2026-09-14T02:45:00Z</Dimension>',
  });
  assert.throws(
    () => parseWeatherCapabilities(stale, 'radar', NOW),
    /weather_observations_expired/,
  );
});

test('un produit inconnu est refusé avant la lecture', () => {
  assert.throws(
    () => parseWeatherCapabilities(capabilities(), 'inconnu', NOW),
    /invalid_weather_metadata/,
  );
});

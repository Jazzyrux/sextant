import assert from 'node:assert/strict';
import test from 'node:test';

import {
  liveFeatureSymbol,
  liveFeatureVisual,
  liveGlyph,
} from './presentation.mjs';

const weather = {
  id: 'smhi-obs',
  name: 'SMHI observation',
  family: 'Météo et aléas',
};

test('features pick their published shape from fields before source family', () => {
  assert.equal(
    liveFeatureSymbol({ props: { mmsi: '211234560', sog: 12 } }, weather),
    'vessel',
  );
  assert.equal(
    liveFeatureSymbol(
      { props: { icao24: 'abc123', callsign: 'AFR123', altitude: 9200 } },
      { id: 'opensky', family: 'Aviation et logistique' },
    ),
    'aircraft',
  );
  assert.equal(
    liveFeatureSymbol({ props: { cloud_cover: 84 } }, weather),
    'cloud',
  );
  assert.equal(
    liveFeatureSymbol({ props: { precipitation: 2.4 } }, weather),
    'rain',
  );
  assert.equal(
    liveFeatureSymbol(
      { props: { magnitude: 5.2, depthKm: 10 } },
      { id: 'usgs-quake', family: 'Événements et contraintes' },
    ),
    'earthquake',
  );
  assert.equal(
    liveFeatureSymbol(
      { props: { frp: 18.4 } },
      { id: 'firms', family: 'Événements et contraintes' },
    ),
    'fire',
  );
  assert.equal(
    liveFeatureSymbol(
      { props: { power_mw: 420 } },
      { id: 'grid', family: 'Énergie et réseaux' },
    ),
    'energy',
  );
  assert.equal(
    liveFeatureSymbol({ props: { value: 4 } }, { id: 'generic' }),
    'dot',
  );
});

test('cloud and quake footprints scale from their readings', () => {
  const small = liveFeatureVisual({ props: { cloud_cover: 0 } }, weather);
  const large = liveFeatureVisual({ props: { cloud_cover: 100 } }, weather);
  assert.equal(small.kind, 'cloud');
  assert.equal(large.kind, 'cloud');
  assert.ok(large.width > small.width);
  assert.ok(large.height > small.height);

  const light = liveFeatureVisual(
    { props: { magnitude: 1 } },
    { id: 'usgs-quake', family: 'Événements et contraintes' },
  );
  const strong = liveFeatureVisual(
    { props: { magnitude: 8 } },
    { id: 'usgs-quake', family: 'Événements et contraintes' },
  );
  assert.equal(light.kind, 'earthquake');
  assert.ok(strong.width > light.width);
  assert.ok(strong.width <= 34);
});

test('each symbol kind shares one cached SVG data URL', () => {
  const aircraftA = liveFeatureVisual(
    { props: { icao24: 'a', callsign: 'A' } },
    { id: 'opensky', family: 'Aviation et logistique' },
  );
  const aircraftB = liveFeatureVisual(
    { props: { icao24: 'b', callsign: 'B' } },
    { id: 'opensky', family: 'Aviation et logistique' },
  );
  assert.equal(aircraftA.image, aircraftB.image);
  assert.match(aircraftA.image, /^data:image\/svg\+xml/);

  const vessel = liveFeatureVisual(
    { props: { mmsi: '1' } },
    { id: 'ais', family: 'Maritime et ports' },
  );
  assert.notEqual(aircraftA.image, vessel.image);
  assert.match(vessel.image, /^data:image\/svg\+xml/);

  // The existing family glyph vocabulary is untouched by the map symbology.
  assert.equal(liveGlyph('Météo et aléas'), '🌩️');
});

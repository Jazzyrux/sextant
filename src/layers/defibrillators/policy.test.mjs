import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFIBRILLATOR_ACCESS_COLORS,
  defibrillatorAccess,
  defibrillatorAccessCounts,
  defibrillatorAccessLabel,
  defibrillatorColor,
  defibrillatorLabel,
  defibrillatorSize,
  defibrillatorSources,
} from './policy.js';

test('access stays unknown when the publication says nothing', () => {
  assert.equal(defibrillatorAccess({}), 'unknown');
  assert.equal(defibrillatorAccess({ access: 'public' }), 'public');
  assert.equal(defibrillatorAccess({ access: 'restricted' }), 'restricted');
  assert.equal(defibrillatorAccess({ access: 'autre' }), 'unknown');
  assert.equal(defibrillatorAccessLabel({}), 'Accès non publié');
});

test('colours and sizes follow the published access', () => {
  assert.equal(
    defibrillatorColor({ access: 'public' }),
    DEFIBRILLATOR_ACCESS_COLORS.public,
  );
  assert.equal(
    defibrillatorColor({ access: 'restricted' }),
    DEFIBRILLATOR_ACCESS_COLORS.restricted,
  );
  assert.equal(
    defibrillatorColor({ access: 'unknown' }),
    DEFIBRILLATOR_ACCESS_COLORS.unknown,
  );
  assert.ok(
    defibrillatorSize({ access: 'public' }) >
      defibrillatorSize({ access: 'unknown' }),
  );
});

test('labels name the site, its place and its access', () => {
  assert.equal(
    defibrillatorLabel({
      name: 'Town Hall',
      locality: 'Trafford',
      access: 'public',
    }),
    'Town Hall · Trafford · Accès public',
  );
  assert.equal(
    defibrillatorLabel({ name: 'Bahnhof', postcode: '4001', access: 'restricted' }),
    'Bahnhof · 4001 · Accès restreint',
  );
  assert.equal(
    defibrillatorLabel({ name: 'Sans lieu', access: 'unknown' }),
    'Sans lieu · Accès non publié',
  );
});

test('counts expose access and provenance without inventing any', () => {
  const points = [
    { access: 'public', source: 'Trafford Data Lab' },
    { access: 'public', source: 'Trafford Data Lab' },
    { access: 'restricted', source: 'Calderdale Council' },
    { access: 'unknown', source: 'Basel-Stadt' },
  ];
  assert.deepEqual(defibrillatorAccessCounts(points), {
    public: 2,
    restricted: 1,
    unknown: 1,
  });
  assert.deepEqual(defibrillatorSources(points), {
    'Trafford Data Lab': 2,
    'Calderdale Council': 1,
    'Basel-Stadt': 1,
  });
});

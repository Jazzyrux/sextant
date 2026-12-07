import assert from 'node:assert/strict';
import test from 'node:test';

import {
  VESSEL_SILHOUETTE_KINDS,
  vesselSilhouetteDataUrl,
  vesselSilhouetteKind,
  vesselSilhouetteSvg,
} from './vesselSilhouettes.js';

test('AIS types map to the correct ship family', () => {
  assert.equal(vesselSilhouetteKind('70'), 'cargo');
  assert.equal(vesselSilhouetteKind('CARGO'), 'cargo');
  assert.equal(vesselSilhouetteKind('80'), 'tanker');
  assert.equal(vesselSilhouetteKind('TANKER'), 'tanker');
  assert.equal(vesselSilhouetteKind('60'), 'passenger');
  assert.equal(vesselSilhouetteKind('PASSENGER'), 'passenger');
  assert.equal(vesselSilhouetteKind('30'), 'fishing');
  assert.equal(vesselSilhouetteKind('FISHING'), 'fishing');
  assert.equal(vesselSilhouetteKind('52'), 'tug');
  assert.equal(vesselSilhouetteKind('PILOT'), 'tug');
  assert.equal(vesselSilhouetteKind('35'), 'military');
  assert.equal(vesselSilhouetteKind('LAW ENFORCE'), 'military');
  assert.equal(vesselSilhouetteKind('36'), 'pleasure');
  assert.equal(vesselSilhouetteKind('PLEASURE'), 'pleasure');
  assert.equal(vesselSilhouetteKind('99'), 'other');
  assert.equal(vesselSilhouetteKind(''), 'other');
  assert.ok(VESSEL_SILHOUETTE_KINDS.includes('cargo'));
});

test('each family renders a distinct hull and superstructure, bow north', () => {
  const types = ['70', '80', '60', '30', '52', '36', '35', '99'];
  const svgs = types.map((type) =>
    vesselSilhouetteSvg(type, { color: '#39d5ff' }),
  );
  assert.equal(new Set(svgs).size, types.length);
  for (const svg of svgs) {
    assert.match(svg, /^<svg /);
    assert.match(svg, /viewBox="0 0 32 32"/);
    assert.match(svg, /<path d="M16 [23]/);
    assert.doesNotMatch(svg, /NaN|undefined/);
  }
  // A tanker is not a cargo ship with the container stacks erased.
  assert.doesNotMatch(vesselSilhouetteSvg('80'), /width="3\.1" height="3"/);
  assert.match(vesselSilhouetteSvg('70'), /width="3\.1" height="3"/);
  // Sailing yachts expose the mast and boom; motor yachts keep a cabin.
  assert.match(vesselSilhouetteSvg('36'), /M16 7\.2V20\.5/);
  assert.doesNotMatch(vesselSilhouetteSvg('37'), /M16 7\.2V20\.5/);
});

test('selected variant changes the tint without changing the family shape', () => {
  const normal = vesselSilhouetteSvg('70', { color: '#39d5ff' });
  const selected = vesselSilhouetteSvg('70', {
    color: '#ffffff',
    selected: true,
  });
  assert.match(normal, /#39d5ff/);
  assert.match(selected, /#ffffff/);
  assert.notEqual(normal, selected);
  assert.equal(
    normal.slice(normal.indexOf('<path')),
    selected.slice(selected.indexOf('<path')),
  );
});

test('data URLs decode to the same SVG and are deterministic', () => {
  const svg = vesselSilhouetteSvg('80', { color: '#ffb347' });
  const url = vesselSilhouetteDataUrl('80', { color: '#ffb347' });
  assert.match(url, /^data:image\/svg\+xml;base64,/);
  assert.equal(Buffer.from(url.split(',')[1], 'base64').toString('utf8'), svg);
  assert.equal(url, vesselSilhouetteDataUrl('80', { color: '#ffb347' }));
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RAMP_PRESETS,
  createRampScale,
  cssColor,
  equalBreaks,
  normalizeStops,
  parseColor,
  quantileBreaks,
  rampColorAt,
} from './colorRamp.js';

test('every colour dialect the app writes parses', () => {
  assert.deepEqual(parseColor('#fff'), [255, 255, 255, 1]);
  assert.deepEqual(parseColor('#0d2137'), [13, 33, 55, 1]);
  assert.deepEqual(parseColor('#0d213780'), [13, 33, 55, 0.502]);
  assert.deepEqual(parseColor('rgb(10, 20, 30)'), [10, 20, 30, 1]);
  assert.deepEqual(parseColor('rgba(10, 20, 30, 0.4)'), [10, 20, 30, 0.4]);
  // A percent alpha is CSS-legal and appears in the shipped palettes.
  assert.deepEqual(parseColor('rgba(10, 20, 30, 50%)'), [10, 20, 30, 0.5]);
  // An unreadable colour is refused, never silently painted black.
  assert.equal(parseColor('chartreuse-ish'), null);
  assert.equal(parseColor(''), null);
});

test('cssColor clamps instead of emitting an invalid channel', () => {
  assert.equal(cssColor([300, -4, 12.6, 2]), 'rgba(255, 0, 13, 1)');
});

test('stops are parsed, sorted and padded to the full domain', () => {
  const stops = normalizeStops([
    { at: 0.8, color: '#ffffff' },
    { at: 0.2, color: '#000000' },
  ]);
  assert.deepEqual(
    stops.map((stop) => stop.at),
    [0, 0.2, 0.8, 1],
  );
  assert.deepEqual(stops[0].rgba, [0, 0, 0, 1]);
  assert.deepEqual(stops[3].rgba, [255, 255, 255, 1]);
  assert.throws(() => normalizeStops([{ at: 0, color: 'nope' }]), TypeError);
});

test('a ramp interpolates between its stops and clamps outside', () => {
  const stops = normalizeStops(RAMP_PRESETS.thermal);
  assert.equal(rampColorAt(stops, 0), 'rgba(13, 33, 55, 1)');
  assert.equal(rampColorAt(stops, 1), 'rgba(254, 243, 199, 1)');
  assert.equal(rampColorAt(stops, -5), 'rgba(13, 33, 55, 1)');
  assert.equal(rampColorAt(stops, 9), 'rgba(254, 243, 199, 1)');
  const middle = parseColor(rampColorAt(stops, 0.5));
  assert.ok(middle[0] > 13 && middle[0] < 254);
});

test('breaks come from the measured values, ascending and unique', () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const breaks = quantileBreaks(values, 4);
  assert.equal(breaks.length, 4);
  for (let index = 1; index < breaks.length; index += 1)
    assert.ok(breaks[index] > breaks[index - 1]);
  assert.deepEqual(quantileBreaks([], 4), []);
  // One distinct value must not fabricate four classes.
  assert.equal(quantileBreaks([7, 7, 7, 7], 4).length, 1);
  assert.deepEqual(equalBreaks(0, 10, 5), [2, 4, 6, 8, 10]);
  assert.deepEqual(equalBreaks(5, 5, 5), []);
});

test('the scale classifies, colours and publishes a legend', () => {
  const scale = createRampScale({
    values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
    count: 5,
  });
  assert.equal(scale.breaks.length, 5);
  assert.ok(scale.classOf(0) <= scale.classOf(100));
  assert.notEqual(scale.colorFor(10), scale.colorFor(100));
  assert.equal(scale.colorFor(null), null);
  assert.equal(scale.colorFor(Number.NaN), null);
  const legend = scale.legend((value) => `${value}`);
  assert.equal(legend.length, scale.breaks.length);
  assert.ok(legend.every((row) => row.color && row.label.includes('–')));
  // The first row starts at the domain minimum, not at a negative value.
  assert.equal(legend[0].from, scale.domain.min);
  assert.equal(legend.at(-1).to, scale.breaks.at(-1));
});

test('a published classification is respected instead of recomputed', () => {
  const scale = createRampScale({
    values: [1, 2, 3],
    breaks: [0.25, 0.5, 1],
  });
  assert.deepEqual(scale.breaks, [0.25, 0.5, 1]);
  assert.equal(scale.classOf(0.2), 0);
  assert.equal(scale.classOf(0.4), 1);
  assert.equal(scale.classOf(0.9), 2);
});

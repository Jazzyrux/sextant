import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloudPuffs, sampleCloudGrid } from './cloudMassField.js';

function image(width, height, painter) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = painter(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
    }
  }
  return { width, height, data };
}

const bounds = { west: -20, south: 10, east: 20, north: 30 };

test('cloud grid samples the observed cloud mask into deterministic cells', () => {
  const pixels = image(64, 32, (x) =>
    x < 32 ? [245, 245, 245, 220] : [20, 20, 20, 0],
  );
  const first = sampleCloudGrid(pixels, bounds, { cols: 8, rows: 4 });
  const second = sampleCloudGrid(pixels, bounds, { cols: 8, rows: 4 });
  assert.deepEqual(first, second);
  assert.ok(first.cells.length > 0);
  assert.ok(first.cells.every((cell) => cell.lon < 0));
  assert.ok(first.cells.every((cell) => cell.coverage > 0.9));
  assert.ok(first.cells.every((cell) => cell.density > 0.5));
});

test('an empty cloud mask produces no puffs', () => {
  const pixels = image(16, 8, () => [0, 0, 0, 0]);
  const grid = sampleCloudGrid(pixels, bounds);
  assert.deepEqual(grid.cells, []);
  assert.deepEqual(buildCloudPuffs(grid.cells), []);
});

test('puffs are deterministic, bounded and capped', () => {
  const pixels = image(48, 24, (x, y) => {
    const alpha = x > 8 && x < 42 && y > 4 && y < 20 ? 230 : 0;
    return [240, 240, 240, alpha];
  });
  const grid = sampleCloudGrid(pixels, bounds, { cols: 16, rows: 8 });
  const first = buildCloudPuffs(grid.cells, { max: 25 });
  const second = buildCloudPuffs(grid.cells, { max: 25 });
  assert.deepEqual(first, second);
  assert.ok(first.length > 0);
  assert.ok(first.length <= 25);
  for (const puff of first) {
    assert.ok(puff.lon >= -20 && puff.lon <= 20);
    assert.ok(puff.lat >= 10 && puff.lat <= 30);
    assert.ok(puff.heightM >= 1_500 && puff.heightM <= 10_500);
    assert.ok(puff.sizeM >= 15_000);
    assert.ok(puff.opacity >= 0.1 && puff.opacity <= 0.46);
  }
});

test('the global puff budget stays bounded even for a fully cloudy raster', () => {
  const pixels = image(48, 24, () => [255, 255, 255, 255]);
  const grid = sampleCloudGrid(pixels, bounds, { cols: 48, rows: 24 });
  const puffs = buildCloudPuffs(grid.cells);
  assert.equal(puffs.length, 300);
});

test('cell coordinates wrap across the antimeridian', () => {
  const pixels = image(8, 4, () => [250, 250, 250, 240]);
  const grid = sampleCloudGrid(
    pixels,
    { west: 170, south: -10, east: -170, north: 10 },
    { cols: 4, rows: 2 },
  );
  assert.ok(grid.cells.length > 0);
  assert.ok(grid.cells.every((cell) => cell.lon >= -180 && cell.lon <= 180));
});
